//! Shared parser for pasted MCP configuration (docs/v3.3/mcp-contract.md §3.6).
//!
//! Used by "paste a config", the GitHub README import and nothing else that
//! could run code: this module is pure text processing. It never touches the
//! file system or the network, never starts a process, and never logs values.
//! Secret-looking values are classified here; the caller moves them into the
//! in-memory paste vault and never returns them to the webview.

use crate::mcp_json_doc::{Node, ObjectMap};
use crate::mcp_mutation;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

pub(crate) const MAX_PASTE_BYTES: usize = 256 * 1024;
pub(crate) const MAX_CANDIDATES: usize = 24;
pub(crate) const MAX_ARGS: usize = 64;

/// Recognised shapes. Serialised as the contract's `McpPasteFormat`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PasteFormat {
    McpServers,
    Named,
    Single,
    CodexToml,
    CodexJson,
    Vscode,
    Opencode,
    AddCommand,
    Readme,
}

impl PasteFormat {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            PasteFormat::McpServers => "mcp-servers",
            PasteFormat::Named => "named",
            PasteFormat::Single => "single",
            PasteFormat::CodexToml => "codex-toml",
            PasteFormat::CodexJson => "codex-json",
            PasteFormat::Vscode => "vscode",
            PasteFormat::Opencode => "opencode",
            PasteFormat::AddCommand => "add-command",
            PasteFormat::Readme => "readme",
        }
    }
}

/// One recognised server. Values in `env` / `headers` may be secrets: they
/// are classified by [`classify_env_value`] / [`classify_header_value`] and
/// must never be returned to the webview as they are.
#[derive(Clone, Default)]
pub(crate) struct ParsedServer {
    pub name: String,
    pub name_suggested: bool,
    /// "stdio" | "http" | "sse"
    pub transport: &'static str,
    pub command: Option<String>,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub url: Option<String>,
    pub env: Vec<(String, String)>,
    pub headers: Vec<(String, String)>,
    /// Codex `env_vars = ["NAME"]` (forwarded references).
    pub env_refs: Vec<String>,
    /// Codex `env_http_headers = {H = "NAME"}`.
    pub header_env_refs: Vec<(String, String)>,
    /// Codex `bearer_token_env_var`.
    pub bearer_env: Option<String>,
    pub codex_required: bool,
    pub warnings: Vec<&'static str>,
}

impl std::fmt::Debug for ParsedServer {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("ParsedServer")
            .field("name", &self.name)
            .field("transport", &self.transport)
            .field("args", &self.args.len())
            .field("env", &self.env.len())
            .field("headers", &self.headers.len())
            .finish()
    }
}

#[derive(Debug, Default)]
pub(crate) struct ParseOutcome {
    pub format: Option<PasteFormat>,
    pub servers: Vec<ParsedServer>,
    /// (name, McpSkipReason)
    pub skipped: Vec<(String, &'static str)>,
}

/// Parses pasted text. `Err("paste-too-large")` above 256 KiB; an
/// unrecognised text is `Ok` with `format: None`.
pub(crate) fn parse(text: &str) -> Result<ParseOutcome, &'static str> {
    if text.len() > MAX_PASTE_BYTES {
        return Err("paste-too-large");
    }
    let text = text.trim_start_matches('\u{feff}');
    // A complete config first: a comment in it may show an install command.
    for body in config_texts(text) {
        if let Some(root) = parse_json_lenient(body).filter(|root| root.as_object().is_some()) {
            let outcome = parse_json_root(&root);
            if outcome.format.is_some() || body == text.trim() {
                return Ok(outcome);
            }
        }
        if body
            .lines()
            .any(|line| line.trim_start().starts_with("[mcp_servers."))
        {
            let outcome = parse_codex_toml(body);
            if outcome.format.is_some() {
                return Ok(outcome);
            }
        }
    }
    Ok(parse_add_commands(text).unwrap_or_default())
}

/// The text itself, then the inside of each Markdown code block in it. The
/// page (`looksLikeMcpConfig`) looks at the first block.
fn config_texts(text: &str) -> Vec<&str> {
    let mut texts = vec![text.trim()];
    for marker in ["```", "~~~"] {
        // Every second part is between an opening and a closing marker.
        let blocks = text.split(marker).skip(1).step_by(2);
        texts.extend(
            blocks
                .filter_map(|block| block.split_once('\n'))
                .map(|(_language, body)| body.trim()),
        );
    }
    texts
}

/// `claude mcp add …` and `codex mcp add …` lines as READMEs print them.
/// The text is only read, never run. `None` when there is no such line.
fn parse_add_commands(text: &str) -> Option<ParseOutcome> {
    // The backticks of a code fence are no line continuation.
    let mut joined = text
        .lines()
        .filter(|line| !line.trim_start().starts_with("```"))
        .collect::<Vec<_>>()
        .join("\n");
    for continuation in ["\\\n", "^\n", "`\n"] {
        joined = joined.replace(continuation, " ");
    }
    let mut outcome = ParseOutcome::default();
    for line in joined.lines() {
        let words = split_words(line.trim().trim_start_matches(['$', '>']));
        let is_add = words.len() > 2
            && mcp_mutation::is_client_add_command(&words[0], &words[1..])
            && matches!(words[2].as_str(), "add" | "add-json");
        if !is_add {
            continue;
        }
        outcome.format = Some(PasteFormat::AddCommand);
        if outcome.servers.len() >= MAX_CANDIDATES {
            outcome.skipped.push((String::new(), "too-many-args"));
            continue;
        }
        match parse_add_command(&words[2], &words[3..]) {
            Ok(server) => outcome.servers.push(server),
            Err((name, reason)) => outcome.skipped.push((name, reason)),
        }
    }
    outcome.format.is_some().then_some(outcome)
}

/// Shell words with `'…'` and `"…"` quotes. A backslash stays as it is
/// (Windows paths), except before a double quote inside double quotes.
fn split_words(line: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word: Option<String> = None;
    let mut quote = None;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        match quote {
            Some(open) if ch == open => quote = None,
            Some('"') if ch == '\\' && chars.peek() == Some(&'"') => {
                word.get_or_insert_default().extend(chars.next());
            }
            None if ch == '"' || ch == '\'' => {
                quote = Some(ch);
                word.get_or_insert_default();
            }
            None if ch.is_whitespace() => words.extend(word.take()),
            _ => word.get_or_insert_default().push(ch),
        }
    }
    words.extend(word);
    words
}

/// The words after `mcp add` / `mcp add-json`, checked like a pasted JSON
/// entry of the same content. An option this does not know, or one without
/// its value, refuses the command: what it means is never guessed.
fn parse_add_command(verb: &str, words: &[String]) -> Result<ParsedServer, (String, &'static str)> {
    const BAD_OPTION: &str = "command-option";
    let mut name = String::new();
    let mut target: Option<String> = None;
    let mut args = Vec::new();
    let mut transport = None;
    let mut env = ObjectMap::new();
    let mut headers = ObjectMap::new();
    let mut bearer_env = None;
    let is_url = |word: &str| word.starts_with("https://") || word.starts_with("http://");
    let mut rest = words.iter().peekable();
    while let Some(word) = rest.next() {
        if word == "--" {
            target = rest.next().cloned();
            args.extend(rest.by_ref().cloned());
            break;
        }
        if word.starts_with('-') {
            let (flag, inline) = match word.split_once('=') {
                Some((flag, value)) => (flag, Some(value.to_string())),
                None => (word.as_str(), None),
            };
            let mut value = || {
                inline
                    .clone()
                    .or_else(|| rest.next_if(|next| !next.starts_with('-')).cloned())
                    .filter(|value| !value.trim().is_empty())
                    .ok_or_else(|| (name.clone(), BAD_OPTION))
            };
            match flag {
                "-t" | "--transport" => transport = Some(value()?),
                "--url" => {
                    let url = value()?;
                    if !is_url(&url) {
                        return Err((name, "invalid-url"));
                    }
                    target = Some(url);
                }
                "--bearer-token-env-var" => bearer_env = Some(value()?),
                "-s" | "--scope" | "--client-id" | "--callback-port" => drop(value()?),
                "--client-secret" => {} // Asks for the value itself.
                "-H" | "--header" => {
                    let header = value()?;
                    let (header, text) = header
                        .split_once(':')
                        .ok_or_else(|| (name.clone(), BAD_OPTION))?;
                    headers.insert(header.trim(), Node::string(text.trim()));
                }
                "-e" | "--env" => {
                    let first = value()?;
                    if !first.contains('=') {
                        return Err((name, BAD_OPTION));
                    }
                    let mut pair = Some(first);
                    // One flag may be followed by several NAME=value words.
                    while let Some((key, text)) =
                        pair.as_deref().and_then(|text| text.split_once('='))
                    {
                        env.insert(key.trim(), Node::string(text));
                        pair = rest
                            .next_if(|next| {
                                next.split_once('=').is_some_and(|(key, _)| {
                                    crate::mcp_secrets::validate_env_name(key).is_ok()
                                })
                            })
                            .cloned();
                    }
                }
                _ => return Err((name, BAD_OPTION)),
            }
        } else if name.is_empty() {
            name = word.clone();
        } else if target.is_none() {
            target = Some(word.clone());
            if verb == "add" && !is_url(word) {
                // Everything after the program belongs to it.
                args.extend(rest.by_ref().cloned());
                break;
            }
        }
    }
    let fail = |reason| (name.clone(), reason);
    let Some((normalized, suggested)) = normalize_name(&name) else {
        return Err(fail("invalid-name"));
    };
    let target = target.ok_or_else(|| fail("unknown-type"))?;
    match transport.as_deref() {
        Some("http" | "sse" | "streamable-http") if !is_url(&target) => {
            return Err(fail("invalid-url"))
        }
        None | Some("stdio" | "http" | "sse" | "streamable-http") => {}
        Some(_) => return Err(fail("unsupported-transport")),
    }
    let object = if verb == "add-json" {
        match parse_json_lenient(&target) {
            Some(Node::Object(object)) => object,
            _ => return Err(fail("unknown-type")),
        }
    } else {
        let mut object = ObjectMap::new();
        if is_url(&target) {
            let kind = transport.filter(|kind| kind == "sse");
            object.insert("type", Node::string(kind.as_deref().unwrap_or("http")));
            object.insert("url", Node::string(target));
            object.insert("headers", Node::Object(headers));
        } else {
            object.insert("command", Node::string(target));
            object.insert("args", Node::string_array(args));
            object.insert("env", Node::Object(env));
        }
        object
    };
    let mut server = parse_json_entry(&name, &object, PasteFormat::AddCommand).map_err(fail)?;
    server.name = normalized;
    server.name_suggested = suggested;
    server.bearer_env = bearer_env;
    Ok(server)
}

/// Strict JSON, then JSONC (comments, trailing commas), then a bare
/// `"name": { … }` fragment wrapped in braces.
pub(crate) fn parse_json_lenient(text: &str) -> Option<Node> {
    let attempt = |candidate: &str| -> Option<Node> {
        if let Some(node) = Node::from_json_text(candidate) {
            return Some(node);
        }
        crate::mcp_json_doc::parse_jsonc_node(candidate).ok()
    };
    let trimmed = text.trim();
    if let Some(node) = attempt(trimmed) {
        return Some(node);
    }
    if trimmed.starts_with('"') {
        let wrapped = format!("{{{}}}", trimmed.trim_end_matches(','));
        return attempt(&wrapped);
    }
    None
}

fn parse_json_root(root: &Node) -> ParseOutcome {
    let Some(object) = root.as_object() else {
        return ParseOutcome::default();
    };
    if let Some(servers) = object.get("mcpServers").and_then(Node::as_object) {
        return parse_named_map(servers, PasteFormat::McpServers);
    }
    if let Some(servers) = object.get("servers").and_then(Node::as_object) {
        return parse_named_map(servers, PasteFormat::Vscode);
    }
    if let Some(mcp) = object.get("mcp").and_then(Node::as_object) {
        if let Some(servers) = mcp.get("servers").and_then(Node::as_object) {
            return parse_named_map(servers, PasteFormat::Vscode);
        }
        let opencode = !mcp.is_empty()
            && mcp.iter().all(|(_, value)| {
                value
                    .get("type")
                    .and_then(Node::as_str)
                    .is_some_and(|kind| kind == "local" || kind == "remote")
                    || value.get("command").and_then(Node::as_array).is_some()
            });
        if opencode {
            return parse_named_map(mcp, PasteFormat::Opencode);
        }
    }
    if let Some(servers) = object.get("mcp_servers").and_then(Node::as_object) {
        return parse_named_map(servers, PasteFormat::CodexJson);
    }
    if is_server_object(object) {
        let mut outcome = ParseOutcome {
            format: Some(PasteFormat::Single),
            ..ParseOutcome::default()
        };
        match parse_json_entry("", object, PasteFormat::Single) {
            Ok(mut server) => {
                server.name = suggest_name(&server);
                server.name_suggested = true;
                outcome.servers.push(server);
            }
            Err(reason) => outcome.skipped.push((String::new(), reason)),
        }
        return outcome;
    }
    if !object.is_empty()
        && object
            .iter()
            .all(|(_, value)| value.as_object().is_some_and(is_server_object))
    {
        return parse_named_map(object, PasteFormat::Named);
    }
    ParseOutcome::default()
}

fn is_server_object(object: &ObjectMap) -> bool {
    matches!(
        object.get("command"),
        Some(Node::String(_)) | Some(Node::Array(_))
    ) || object.get("url").and_then(Node::as_str).is_some()
}

fn parse_named_map(map: &ObjectMap, format: PasteFormat) -> ParseOutcome {
    let mut outcome = ParseOutcome {
        format: Some(format),
        ..ParseOutcome::default()
    };
    for (name, value) in map.iter() {
        if outcome.servers.len() >= MAX_CANDIDATES {
            outcome.skipped.push((name.clone(), "too-many-args"));
            continue;
        }
        let Some(object) = value.as_object() else {
            outcome.skipped.push((name.clone(), "unknown-type"));
            continue;
        };
        match parse_json_entry(name, object, format) {
            Ok(mut server) => match normalize_name(name) {
                Some((normalized, suggested)) => {
                    server.name = normalized;
                    server.name_suggested = suggested;
                    outcome.servers.push(server);
                }
                None => outcome.skipped.push((name.clone(), "invalid-name")),
            },
            Err(reason) => outcome.skipped.push((name.clone(), reason)),
        }
    }
    outcome
}

fn string_field(object: &ObjectMap, key: &str) -> Option<String> {
    object
        .get(key)
        .and_then(Node::as_str)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn string_pairs(value: Option<&Node>) -> Vec<(String, String)> {
    let Some(map) = value.and_then(Node::as_object) else {
        return Vec::new();
    };
    map.iter()
        .filter_map(|(key, value)| match value {
            Node::String(text) => Some((key.clone(), text.clone())),
            Node::Number(number) => Some((key.clone(), number.to_string())),
            Node::Bool(flag) => Some((key.clone(), flag.to_string())),
            _ => None,
        })
        .collect()
}

fn parse_json_entry(
    name: &str,
    object: &ObjectMap,
    format: PasteFormat,
) -> Result<ParsedServer, &'static str> {
    let declared = object.get("type").and_then(Node::as_str);
    let (mut command, mut args) = match object.get("command") {
        Some(Node::String(text)) => (Some(text.trim().to_string()), Vec::new()),
        Some(Node::Array(items)) => {
            let mut parts = items
                .iter()
                .map(|item| item.as_str().map(str::to_string).ok_or("unknown-type"))
                .collect::<Result<Vec<_>, _>>()?;
            if parts.is_empty() {
                return Err("unknown-type");
            }
            let first = parts.remove(0);
            (Some(first), parts)
        }
        Some(_) => return Err("unknown-type"),
        None => (None, Vec::new()),
    };
    if let Some(Node::Array(items)) = object.get("args") {
        for item in items {
            match item {
                Node::String(text) => args.push(text.clone()),
                Node::Number(number) => args.push(number.to_string()),
                _ => return Err("unknown-type"),
            }
        }
    }
    let url = string_field(object, "url").or_else(|| string_field(object, "serverUrl"));
    let transport = match declared {
        Some("stdio") | Some("local") => "stdio",
        Some("http") | Some("streamable-http") | Some("streamableHttp") | Some("remote") => "http",
        Some("sse") => "sse",
        Some(_) => return Err("unknown-type"),
        None if url.is_some() && command.is_none() => "http",
        None => "stdio",
    };
    let mut server = ParsedServer {
        name: name.to_string(),
        transport,
        ..ParsedServer::default()
    };
    if transport == "stdio" {
        let Some(raw_command) = command.take().filter(|value| !value.is_empty()) else {
            return Err("unknown-type");
        };
        let (command, args, unwrapped) = unwrap_windows_cmd(raw_command, args);
        if unwrapped {
            server.warnings.push("windows-cmd-unwrapped");
        }
        if args.len() > MAX_ARGS {
            return Err("too-many-args");
        }
        if mcp_mutation::validate_command(&command).is_err() {
            return Err("shell-command");
        }
        if mcp_mutation::validate_arguments(&args).is_err() {
            return Err("secret-in-args");
        }
        if mcp_mutation::command_stem(&command) == "docker" {
            server.warnings.push("docker-needs-running");
        }
        server.command = Some(command);
        server.args = args;
        server.cwd = string_field(object, "cwd");
        let env_key = if format == PasteFormat::Opencode {
            "environment"
        } else {
            "env"
        };
        server.env = string_pairs(object.get(env_key));
    } else {
        let Some(url) = url else {
            return Err("invalid-url");
        };
        if mcp_mutation::validate_safe_url(&url).is_err() {
            return Err("invalid-url");
        }
        server.url = Some(url);
        server.headers = string_pairs(object.get("headers"));
        server
            .headers
            .extend(string_pairs(object.get("http_headers")));
    }
    if format == PasteFormat::CodexJson {
        apply_codex_reference_keys_json(object, &mut server)?;
    }
    if server.env.len() > MAX_ARGS || server.headers.len() > MAX_ARGS {
        return Err("too-many-args");
    }
    Ok(server)
}

fn apply_codex_reference_keys_json(
    object: &ObjectMap,
    server: &mut ParsedServer,
) -> Result<(), &'static str> {
    if let Some(Node::Array(items)) = object.get("env_vars") {
        for item in items {
            let name = item.as_str().ok_or("codex-structured-env")?;
            server.env_refs.push(name.to_string());
        }
    }
    for (header, variable) in string_pairs(object.get("env_http_headers")) {
        server.header_env_refs.push((header, variable));
    }
    server.bearer_env = string_field(object, "bearer_token_env_var");
    server.codex_required = object.get("required").and_then(Node::as_bool) == Some(true);
    Ok(())
}

fn parse_codex_toml(text: &str) -> ParseOutcome {
    let mut outcome = ParseOutcome {
        format: Some(PasteFormat::CodexToml),
        ..ParseOutcome::default()
    };
    let Ok(document) = text.parse::<toml_edit::DocumentMut>() else {
        outcome.format = None;
        return outcome;
    };
    let Some(servers) = document
        .get("mcp_servers")
        .and_then(|item| item.as_table_like())
    else {
        return outcome;
    };
    for (name, item) in servers.iter() {
        if outcome.servers.len() >= MAX_CANDIDATES {
            outcome.skipped.push((name.to_string(), "too-many-args"));
            continue;
        }
        let Some(node) = mcp_mutation::toml_item_to_node(item) else {
            continue;
        };
        let Some(object) = node.as_object() else {
            outcome.skipped.push((name.to_string(), "unknown-type"));
            continue;
        };
        if let Some(Node::Array(items)) = object.get("env_vars") {
            if items.iter().any(|item| item.as_str().is_none()) {
                outcome
                    .skipped
                    .push((name.to_string(), "codex-structured-env"));
                continue;
            }
        }
        match parse_json_entry(name, object, PasteFormat::CodexJson) {
            Ok(mut server) => match normalize_name(name) {
                Some((normalized, suggested)) => {
                    server.name = normalized;
                    server.name_suggested = suggested;
                    outcome.servers.push(server);
                }
                None => outcome.skipped.push((name.to_string(), "invalid-name")),
            },
            Err(reason) => outcome.skipped.push((name.to_string(), reason)),
        }
    }
    outcome
}

/// `cmd /c <runner> …` → `<runner> …` (§2.5); returns whether it unwrapped.
pub(crate) fn unwrap_windows_cmd(
    command: String,
    mut args: Vec<String>,
) -> (String, Vec<String>, bool) {
    let is_cmd = command.eq_ignore_ascii_case("cmd") || command.eq_ignore_ascii_case("cmd.exe");
    // `cmd /c call <runner> …` (a runner path with a space) is the same wrapper.
    let index = match args.get(1) {
        Some(word) if word.eq_ignore_ascii_case("call") => 2,
        _ => 1,
    };
    if is_cmd
        && args.len() > index
        && args[0].eq_ignore_ascii_case("/c")
        && mcp_mutation::is_wrap_family(&args[index])
    {
        let mut rest = args.split_off(index);
        let runner = rest.remove(0);
        return (runner, rest, true);
    }
    (command, args, false)
}

/// Library name rule (§2.2): `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`.
pub(crate) fn is_valid_library_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name.bytes().enumerate().all(|(index, byte)| {
            byte.is_ascii_alphanumeric() || (index > 0 && matches!(byte, b'_' | b'-'))
        })
        && !mcp_mutation::CLAUDE_RESERVED_NAMES
            .iter()
            .any(|reserved| name.eq_ignore_ascii_case(reserved))
}

/// Keeps a valid name; otherwise suggests a sanitised one.
fn normalize_name(name: &str) -> Option<(String, bool)> {
    if is_valid_library_name(name) {
        return Some((name.to_string(), false));
    }
    let sanitized = sanitize_name(name);
    is_valid_library_name(&sanitized).then_some((sanitized, true))
}

pub(crate) fn sanitize_name(raw: &str) -> String {
    let mut out = String::new();
    for ch in raw.trim().chars() {
        let mapped = if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            ch.to_ascii_lowercase()
        } else {
            '-'
        };
        if mapped == '-' && (out.is_empty() || out.ends_with('-')) {
            continue;
        }
        out.push(mapped);
    }
    let trimmed = out.trim_matches(|ch| ch == '-' || ch == '_').to_string();
    trimmed.chars().take(64).collect()
}

/// A name for a server pasted without one (§3.6 "Suggested name").
pub(crate) fn suggest_name(server: &ParsedServer) -> String {
    let candidate = if let Some(url) = &server.url {
        host_label(url)
    } else {
        package_label(server.command.as_deref().unwrap_or_default(), &server.args)
    };
    let sanitized = sanitize_name(&candidate);
    if is_valid_library_name(&sanitized) {
        sanitized
    } else {
        "mcp-server".to_string()
    }
}

fn host_label(url: &str) -> String {
    let host = url_host(url).unwrap_or_default();
    let labels = host.split('.').collect::<Vec<_>>();
    if labels.len() >= 2 {
        labels[labels.len() - 2].to_string()
    } else {
        host
    }
}

/// Lowercase hostname without port, credentials, path or query.
pub(crate) fn url_host(url: &str) -> Option<String> {
    let rest = url.split_once("://")?.1;
    let authority = rest.split(['/', '?', '#']).next()?;
    let authority = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host)| host);
    let host = if authority.starts_with('[') {
        authority
            .split_once(']')
            .map(|(host, _)| format!("{host}]"))
            .unwrap_or_default()
    } else {
        authority.split(':').next().unwrap_or_default().to_string()
    };
    let host = host.to_ascii_lowercase();
    (!host.is_empty()).then_some(host)
}

fn package_label(command: &str, args: &[String]) -> String {
    let subject = subject_of(command, args).unwrap_or_default();
    let mut name = subject.as_str();
    // Drop a version suffix (`pkg@latest`) but keep the scope's leading `@`.
    let without_version = match name.rfind('@') {
        Some(index) if index > 0 => &name[..index],
        _ => name,
    };
    name = without_version;
    let (scope, package) = match name.strip_prefix('@') {
        Some(scoped) => match scoped.split_once('/') {
            Some((scope, package)) => (Some(scope), package),
            None => (None, scoped),
        },
        None => (None, name),
    };
    let package = package.rsplit(['/', '\\']).next().unwrap_or(package);
    let mut stripped = package.to_ascii_lowercase();
    for prefix in ["mcp-server-", "server-", "mcp-"] {
        if let Some(rest) = stripped.strip_prefix(prefix) {
            stripped = rest.to_string();
        }
    }
    for suffix in ["-mcp-server", "-server", "-mcp", ".py", ".js"] {
        if let Some(rest) = stripped.strip_suffix(suffix) {
            stripped = rest.to_string();
        }
    }
    if stripped.is_empty() || stripped == "mcp" || stripped == "server" {
        return scope.unwrap_or("mcp-server").to_string();
    }
    stripped
}

/// The display subject of a stdio command (§1.3): the package for runners,
/// `python -m X`, the file of `node <file>`, the image of `docker run`. Never
/// an argument that holds a key or a password.
pub(crate) fn subject_of(command: &str, args: &[String]) -> Option<String> {
    let runner = mcp_mutation::command_stem(command);
    let first_positional =
        |from: usize| (from..args.len()).find(|index| !args[*index].starts_with('-'));
    let file_name = |value: &str| {
        value
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or(value)
            .to_string()
    };
    let (index, is_file) = match runner.as_str() {
        "npx" | "pnpx" | "bunx" | "uvx" => (first_positional(0), false),
        "npm" | "pnpm" | "yarn"
            if args
                .first()
                .is_some_and(|first| first == "exec" || first == "dlx") =>
        {
            (first_positional(1), false)
        }
        "python" | "python3" | "py" => match args.windows(2).position(|pair| pair[0] == "-m") {
            Some(index) => (Some(index + 1), false),
            None => (first_positional(0), true),
        },
        "node" | "deno" | "bun" => (first_positional(0), true),
        "docker" | "podman" => (args.iter().rposition(|item| !item.starts_with('-')), false),
        _ => {
            let path = args
                .first()
                .is_some_and(|first| first.contains(['/', '\\']));
            (path.then_some(0), true)
        }
    };
    // Checked as a whole: the "file name" of an address is its password part.
    let index = index.filter(|index| !crate::mcp_library::looks_like_secret_arg(args, *index))?;
    let subject = if is_file {
        file_name(&args[index])
    } else {
        args[index].clone()
    };
    // The last part of an address can be a key of its own.
    (!crate::mcp_library::looks_like_secret_arg(std::slice::from_ref(&subject), 0))
        .then_some(subject)
}

/// How a pasted env/header value should be treated.
#[derive(Clone, PartialEq, Eq)]
pub(crate) enum ValueKind {
    /// A placeholder: the field becomes a secret without a value. The
    /// variable name comes from the placeholder when it names one.
    Placeholder { env_var: Option<String> },
    /// A real-looking secret value (goes to the paste vault).
    Secret(String),
    /// A non-secret literal (stays plain env).
    Literal(String),
}

impl std::fmt::Debug for ValueKind {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ValueKind::Placeholder { env_var } => write!(formatter, "Placeholder({env_var:?})"),
            ValueKind::Secret(_) => formatter.write_str("Secret(••••)"),
            ValueKind::Literal(_) => formatter.write_str("Literal(…)"),
        }
    }
}

/// The variable a placeholder names (`${VAR}`, `${env:VAR}`, `$VAR`).
pub(crate) fn placeholder_variable(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if let Some(name) = crate::mcp_center::env_reference_name(trimmed) {
        return Some(name.to_string());
    }
    let bare = trimmed.strip_prefix('$')?;
    let valid = !bare.is_empty()
        && bare
            .chars()
            .next()
            .is_some_and(|ch| ch == '_' || ch.is_ascii_alphabetic())
        && bare
            .chars()
            .all(|ch| ch == '_' || ch.is_ascii_alphanumeric());
    valid.then(|| bare.to_string())
}

pub(crate) fn is_placeholder(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() || placeholder_variable(trimmed).is_some() {
        return true;
    }
    let lower = trimmed.to_ascii_lowercase();
    (trimmed.starts_with("${input:") && trimmed.ends_with('}'))
        || (trimmed.starts_with('<') && trimmed.ends_with('>'))
        || lower.starts_with("your_")
        || lower.starts_with("your-")
        || lower.starts_with("your ")
        || lower.starts_with("xxx")
        || lower.ends_with("_here")
        || lower.ends_with("-here")
        || lower == "changeme"
}

/// The sample text a README puts where the key goes: `ntn_****`, `sk-...`,
/// `fc-YOUR_API_KEY`, 您申请的key. Only asked about values that should be a
/// key; a folder path may hold any of this.
fn is_sample_key(value: &str) -> bool {
    let lower = value.trim().to_ascii_lowercase();
    !lower.is_ascii()
        || lower.contains("***")
        || lower.ends_with("...")
        || lower
            .split_once('<')
            .is_some_and(|(_, rest)| rest.contains('>'))
        || lower.contains(":password@")
        || lower.contains(":pass@")
        || (lower.contains("your")
            && ["key", "token", "secret", "password"]
                .iter()
                .any(|word| lower.contains(word)))
}

/// Secret heuristic on a variable / header name (§3.6).
pub(crate) fn name_looks_secret(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    const SUBSTRINGS: [&str; 7] = [
        "TOKEN",
        "SECRET",
        "PASSWORD",
        "PASSWD",
        "CREDENTIAL",
        "COOKIE",
        "APIKEY",
    ];
    const SEGMENTS: [&str; 7] = [
        "KEY",
        "PAT",
        "AUTH",
        "AUTHORIZATION",
        "SESSION",
        "PWD",
        "SID",
    ];
    SUBSTRINGS.iter().any(|marker| upper.contains(marker))
        || upper
            .split(['_', '-'])
            .any(|segment| SEGMENTS.contains(&segment))
}

pub(crate) fn classify_env_value(name: &str, value: &str) -> ValueKind {
    let secret = name_looks_secret(name)
        || mcp_mutation::has_common_secret_prefix(value)
        || crate::mcp_secrets::carries_credentials(value);
    if is_placeholder(value) || (secret && is_sample_key(value)) {
        return ValueKind::Placeholder {
            env_var: placeholder_variable(value),
        };
    }
    if secret {
        ValueKind::Secret(value.to_string())
    } else {
        ValueKind::Literal(value.to_string())
    }
}

/// Header values are always secrets (§3.6). Returns whether the value was a
/// `Bearer …` value, and the classified remainder.
pub(crate) fn classify_header_value(value: &str) -> (bool, ValueKind) {
    let trimmed = value.trim();
    let (bearer, rest) = match trimmed
        .strip_prefix("Bearer ")
        .or_else(|| trimmed.strip_prefix("bearer "))
    {
        Some(rest) => (true, rest.trim()),
        None => (false, trimmed),
    };
    if is_placeholder(rest) || is_sample_key(rest) {
        return (
            bearer,
            ValueKind::Placeholder {
                env_var: placeholder_variable(rest),
            },
        );
    }
    (bearer, ValueKind::Secret(rest.to_string()))
}

// ---------------------------------------------------------------------------
// Paste vault: pasted secret values live only here, in process memory.
// ---------------------------------------------------------------------------

const VAULT_TTL: Duration = Duration::from_secs(15 * 60);
const VAULT_MAX_HANDLES: usize = 64;

struct VaultEntry {
    created: Instant,
    values: HashMap<String, String>,
}

fn vault() -> &'static Mutex<HashMap<String, VaultEntry>> {
    static VAULT: OnceLock<Mutex<HashMap<String, VaultEntry>>> = OnceLock::new();
    VAULT.get_or_init(|| Mutex::new(HashMap::new()))
}

fn prune_vault(map: &mut HashMap<String, VaultEntry>) {
    map.retain(|_, entry| entry.created.elapsed() <= VAULT_TTL);
    while map.len() >= VAULT_MAX_HANDLES {
        let Some(oldest) = map
            .iter()
            .min_by_key(|(_, entry)| entry.created)
            .map(|(key, _)| key.clone())
        else {
            break;
        };
        map.remove(&oldest);
    }
}

/// Stores pasted secret values and returns the paste handle. `values` maps
/// per-value handles (`v1`, `v2`, …) to secret values.
pub(crate) fn vault_store(values: HashMap<String, String>) -> Option<String> {
    if values.is_empty() {
        return None;
    }
    let handle = format!("paste-{}", uuid::Uuid::new_v4().simple());
    let mut map = vault()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    prune_vault(&mut map);
    map.insert(
        handle.clone(),
        VaultEntry {
            created: Instant::now(),
            values,
        },
    );
    Some(handle)
}

/// Looks up a pasted value. `None` means expired or unknown.
pub(crate) fn vault_get(handle: &str, value_handle: &str) -> Option<String> {
    let mut map = vault()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    map.retain(|_, entry| entry.created.elapsed() <= VAULT_TTL);
    map.get(handle)
        .and_then(|entry| entry.values.get(value_handle).cloned())
}

/// Clears a paste handle after use.
pub(crate) fn vault_clear(handle: &str) {
    vault()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(handle);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(outcome: &ParseOutcome) -> Vec<String> {
        outcome
            .servers
            .iter()
            .map(|server| server.name.clone())
            .collect()
    }

    /// The install commands of Claude Code and Codex become an entry; they
    /// are only read.
    #[test]
    fn pasted_add_commands_become_entries() {
        let text = "Run this:\n\n$ claude mcp add brave -s user -e BRAVE_API_KEY=abc -e MODE=\"a b\" -- npx -y brave-mcp --port 1\nclaude mcp add --transport http notion https://mcp.notion.com/mcp \\\n  --header \"Authorization: Bearer tok\"\ncodex mcp add docs --env DOCS_TOKEN=x -- uvx docs-mcp\ncodex mcp add remote --url https://remote.example.test/mcp --bearer-token-env-var REMOTE_TOKEN\nclaude mcp add-json extra '{\"command\":\"node\",\"args\":[\"C:\\\\x\\\\s.js\"]}'\nclaude mcp list\n";
        let outcome = parse(text).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::AddCommand));
        assert_eq!(
            names(&outcome),
            ["brave", "notion", "docs", "remote", "extra"]
        );
        let [brave, notion, docs, remote, extra] = outcome.servers.as_slice() else {
            panic!("five servers");
        };
        assert_eq!(brave.command.as_deref(), Some("npx"));
        assert_eq!(brave.args, ["-y", "brave-mcp", "--port", "1"]);
        assert_eq!(
            brave.env,
            [
                ("BRAVE_API_KEY".to_string(), "abc".to_string()),
                ("MODE".to_string(), "a b".to_string())
            ]
        );
        assert_eq!(notion.transport, "http");
        assert_eq!(notion.url.as_deref(), Some("https://mcp.notion.com/mcp"));
        assert_eq!(
            notion.headers,
            [("Authorization".to_string(), "Bearer tok".to_string())]
        );
        assert_eq!(docs.args, ["docs-mcp"]);
        assert_eq!(remote.bearer_env.as_deref(), Some("REMOTE_TOKEN"));
        assert_eq!(extra.args, ["C:\\x\\s.js"]);
    }

    /// A complete config wins over a command in its comments, and a command
    /// with an unclear option is refused instead of guessed.
    #[test]
    fn a_config_wins_over_commands_and_unclear_options_are_refused() {
        let config = "{\n/*\nclaude mcp add example -- npx demo\n*/\n\"mcpServers\":{\"real\":{\"command\":\"npx\",\"args\":[\"real-mcp\"]}}}";
        let around = format!("Put this in the file:\n\n```jsonc\n{config}\n```\n\nThen restart.");
        for text in [config, around.as_str()] {
            let outcome = parse(text).unwrap();
            assert_eq!(outcome.format, Some(PasteFormat::McpServers));
            assert_eq!(names(&outcome), ["real"]);
        }
        for (command, reason) in [
            (
                "codex mcp add docs --url --bearer-token-env-var KEY",
                "command-option",
            ),
            ("codex mcp add docs --url docs.example.test", "invalid-url"),
            (
                "codex mcp add docs --unknown yes -- npx docs",
                "command-option",
            ),
            (
                "claude mcp add docs -e API_KEY -- npx docs",
                "command-option",
            ),
            ("claude mcp add docs -- npx docs --scope", ""),
            (
                "claude mcp add -t http docs docs.example.test/mcp",
                "invalid-url",
            ),
            ("claude mcp add docs --scope", "command-option"),
        ] {
            let outcome = parse(command).unwrap();
            let skipped = outcome.skipped.first().map_or("", |(_, reason)| *reason);
            assert_eq!(skipped, reason, "{command}");
            assert_eq!(outcome.servers.is_empty(), !reason.is_empty(), "{command}");
        }
    }

    /// The fence of a plain code block is not part of its first command.
    #[test]
    fn commands_in_a_plain_code_block_are_read() {
        for newline in ["\n", "\r\n"] {
            let text = "Install:\n\n```\nclaude mcp add docs -- npx docs\ncodex mcp add notes `\n  --url https://notes.example.test/mcp\n```\n```\nclaude mcp add last -- uvx last\n```\n"
                .replace('\n', newline);
            let outcome = parse(&text).unwrap();
            assert_eq!(names(&outcome), ["docs", "notes", "last"]);
            assert!(outcome.skipped.is_empty());
        }
    }

    /// P1: every documented format, fenced and JSONC.
    #[test]
    fn paste_recognizes_all_formats() {
        let mcp_servers = r#"{"mcpServers":{"context7":{"command":"npx","args":["-y","@upstash/context7-mcp"]},"github":{"type":"http","url":"https://api.githubcopilot.com/mcp/","headers":{"Authorization":"Bearer ${GITHUB_PAT}"}}}}"#;
        let outcome = parse(mcp_servers).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::McpServers));
        assert_eq!(names(&outcome), ["context7", "github"]);
        assert_eq!(outcome.servers[1].transport, "http");

        let named = "\"memory\": {\"command\": \"npx\", \"args\": [\"-y\", \"@modelcontextprotocol/server-memory\"]}";
        let outcome = parse(named).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::Named));
        assert_eq!(names(&outcome), ["memory"]);

        let single = r#"{"command":"npx","args":["-y","@upstash/context7-mcp"]}"#;
        let outcome = parse(single).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::Single));
        assert_eq!(names(&outcome), ["context7"]);
        assert!(outcome.servers[0].name_suggested);

        let toml = "[mcp_servers.docs]\ncommand = \"uvx\"\nargs = [\"mcp-server-fetch\"]\nenv_vars = [\"DOCS_TOKEN\"]\n\n[mcp_servers.docs.env]\nMODE = \"fast\"\n\n[mcp_servers.remote]\nurl = \"https://example.test/mcp\"\nbearer_token_env_var = \"REMOTE_TOKEN\"\n";
        let outcome = parse(toml).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::CodexToml));
        assert_eq!(names(&outcome), ["docs", "remote"]);
        assert_eq!(
            outcome.servers[0].env,
            [("MODE".to_string(), "fast".to_string())]
        );
        assert_eq!(outcome.servers[0].env_refs, ["DOCS_TOKEN"]);
        assert_eq!(
            outcome.servers[1].bearer_env.as_deref(),
            Some("REMOTE_TOKEN")
        );

        let codex_json = r#"{"mcp_servers":{"docs":{"command":"uvx","args":["mcp-server-fetch"],"env_vars":["DOCS_TOKEN"]}}}"#;
        let outcome = parse(codex_json).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::CodexJson));
        assert_eq!(outcome.servers[0].env_refs, ["DOCS_TOKEN"]);

        let vscode = r#"{"servers":{"github":{"type":"http","url":"https://api.githubcopilot.com/mcp/","headers":{"Authorization":"Bearer ${input:github_mcp_pat}"}}},"inputs":[]}"#;
        let outcome = parse(vscode).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::Vscode));
        let (bearer, kind) = classify_header_value(&outcome.servers[0].headers[0].1);
        assert!(bearer);
        assert_eq!(kind, ValueKind::Placeholder { env_var: None });

        let opencode = r#"{"mcp":{"local-one":{"type":"local","command":["npx","-y","@playwright/mcp@latest"],"environment":{"MODE":"x"}},"remote-one":{"type":"remote","url":"https://mcp.context7.com/mcp","headers":{"CONTEXT7_API_KEY":"YOUR_API_KEY"}}}}"#;
        let outcome = parse(opencode).unwrap();
        assert_eq!(outcome.format, Some(PasteFormat::Opencode));
        assert_eq!(outcome.servers[0].command.as_deref(), Some("npx"));
        assert_eq!(outcome.servers[0].args, ["-y", "@playwright/mcp@latest"]);
        assert_eq!(
            outcome.servers[0].env,
            [("MODE".to_string(), "x".to_string())]
        );
        assert_eq!(outcome.servers[1].transport, "http");

        let fenced = "```jsonc\n{\n  // comment\n  \"mcpServers\": {\"fetch\": {\"command\": \"uvx\", \"args\": [\"mcp-server-fetch\"],},},\n}\n```";
        let outcome = parse(fenced).unwrap();
        assert_eq!(names(&outcome), ["fetch"]);

        let wrapped = r#"{"mcpServers":{"memory":{"command":"cmd","args":["/c","npx","-y","@modelcontextprotocol/server-memory"]}}}"#;
        let outcome = parse(wrapped).unwrap();
        assert_eq!(outcome.servers[0].command.as_deref(), Some("npx"));
        assert!(outcome.servers[0]
            .warnings
            .contains(&"windows-cmd-unwrapped"));

        assert_eq!(parse("not a config").unwrap().format, None);
        assert_eq!(
            parse(&"x".repeat(MAX_PASTE_BYTES + 1)).unwrap_err(),
            "paste-too-large"
        );
    }

    /// P3: `--port=3000` and `task-master-ai` are kept; credentials in args
    /// skip the candidate with a reason instead of dropping it silently.
    #[test]
    fn paste_keeps_equals_args_and_names_skip_reasons() {
        let text = r#"{"mcpServers":{
            "ports":{"command":"node","args":["server.js","--port=3000"]},
            "taskmaster":{"command":"npx","args":["-y","--package=task-master-ai","task-master-ai"]},
            "leaky":{"command":"npx","args":["-y","pkg","--api-key","sk-live-should-not-pass"]},
            "shell":{"command":"powershell","args":["-c","calc"]},
            "remote":{"url":"https://example.test/mcp?token=abc"},
            "odd":{"type":"websocket","url":"wss://example.test"}
        }}"#;
        let outcome = parse(text).unwrap();
        assert_eq!(names(&outcome), ["ports", "taskmaster"]);
        assert_eq!(outcome.servers[0].args, ["server.js", "--port=3000"]);
        let reasons = outcome
            .skipped
            .iter()
            .map(|(name, reason)| (name.as_str(), *reason))
            .collect::<Vec<_>>();
        assert!(reasons.contains(&("leaky", "secret-in-args")));
        assert!(reasons.contains(&("shell", "shell-command")));
        assert!(reasons.contains(&("remote", "invalid-url")));
        assert!(reasons.contains(&("odd", "unknown-type")));
        assert!(!format!("{outcome:?}").contains("sk-live-should-not-pass"));
    }

    #[test]
    fn suggested_names_follow_the_contract_examples() {
        let server = |command: &str, args: &[&str]| ParsedServer {
            command: Some(command.to_string()),
            args: args.iter().map(|value| value.to_string()).collect(),
            ..ParsedServer::default()
        };
        assert_eq!(
            suggest_name(&server("npx", &["-y", "@upstash/context7-mcp"])),
            "context7"
        );
        assert_eq!(suggest_name(&server("uvx", &["mcp-server-fetch"])), "fetch");
        assert_eq!(
            suggest_name(&server(
                "npx",
                &["-y", "@modelcontextprotocol/server-memory"]
            )),
            "memory"
        );
        assert_eq!(
            suggest_name(&server("npx", &["@playwright/mcp@latest"])),
            "playwright"
        );
        let remote = ParsedServer {
            url: Some("https://api.githubcopilot.com/mcp/".to_string()),
            ..ParsedServer::default()
        };
        assert_eq!(suggest_name(&remote), "githubcopilot");
        assert_eq!(
            subject_of(
                "docker",
                &[
                    "run".into(),
                    "-i".into(),
                    "--rm".into(),
                    "mcp/memory".into()
                ]
            )
            .as_deref(),
            Some("mcp/memory")
        );
        assert_eq!(
            subject_of("python", &["-m".into(), "origin_mcp".into()]).as_deref(),
            Some("origin_mcp")
        );
        // A key as the last part of an address is not a name to show.
        let address = "https://example.test/mcp/sk-abcdefghijklmnop";
        assert_eq!(subject_of("mcp-remote", &[address.into()]), None);
        assert_eq!(subject_of("docker", &["run".into(), address.into()]), None);
    }

    /// P2 (parser part): placeholders and secret classification.
    #[test]
    fn placeholders_and_secret_values_are_classified() {
        for placeholder in [
            "${API_KEY}",
            "${env:API_KEY}",
            "$API_KEY",
            "${input:token}",
            "<your key>",
            "YOUR_API_KEY",
            "your-token",
            "xxxxxxxx",
            "PASTE_KEY_HERE",
            "",
        ] {
            assert!(is_placeholder(placeholder), "{placeholder}");
        }
        assert_eq!(
            classify_env_value("GITHUB_TOKEN", "${GH_TOKEN}"),
            ValueKind::Placeholder {
                env_var: Some("GH_TOKEN".to_string())
            }
        );
        assert!(matches!(
            classify_env_value("GITHUB_TOKEN", "ghp_realvalue123"),
            ValueKind::Secret(_)
        ));
        assert!(matches!(
            classify_env_value("MODE", "sk-live-1234567890"),
            ValueKind::Secret(_)
        ));
        assert!(matches!(
            classify_env_value("GITHUB_OAUTH_CALLBACK_PORT", "8085"),
            ValueKind::Literal(_)
        ));
        // The sample text of a README is not a key …
        for sample in [
            "ntn_****",
            "sk-...",
            "fc-YOUR_API_KEY",
            "您申请的key",
            "<token>-eu",
        ] {
            assert!(
                matches!(
                    classify_env_value("NOTION_TOKEN", sample),
                    ValueKind::Placeholder { .. }
                ),
                "{sample}"
            );
            assert!(matches!(
                classify_header_value(&format!("Bearer {sample}")).1,
                ValueKind::Placeholder { .. }
            ));
        }
        // … but a folder may be called anything.
        assert_eq!(
            classify_env_value("DATA_DIR", "D:/资料/your key"),
            ValueKind::Literal("D:/资料/your key".to_string())
        );
        // A password inside an address is a key.
        assert!(matches!(
            classify_env_value("DATABASE_URL", "postgresql://u:hunter22@db.test/x"),
            ValueKind::Secret(_)
        ));
        assert!(!name_looks_secret("PYTHONPATH"));
        assert!(name_looks_secret("BRAVE_API_KEY"));
        assert!(
            !format!("{:?}", classify_env_value("TOKEN", "never-print")).contains("never-print")
        );
    }

    #[test]
    fn vault_values_expire_and_clear() {
        let mut values = HashMap::new();
        values.insert("v1".to_string(), "secret-value".to_string());
        let handle = vault_store(values).unwrap();
        assert_eq!(vault_get(&handle, "v1").as_deref(), Some("secret-value"));
        vault_clear(&handle);
        assert!(vault_get(&handle, "v1").is_none());
        assert!(vault_store(HashMap::new()).is_none());
    }
}
