import { useRef, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";

export function isImeComposing(event: Pick<KeyboardEvent, "isComposing" | "keyCode">) {
  return event.isComposing || event.keyCode === 229;
}

export function useImeFormGuard() {
  const composingEnter = useRef(false);
  return {
    onKeyDownCapture(event: ReactKeyboardEvent<HTMLFormElement>) {
      composingEnter.current = isImeComposing(event.nativeEvent) && (event.key === "Enter" || event.nativeEvent.keyCode === 229);
    },
    onKeyUpCapture() { composingEnter.current = false; },
    onPointerDownCapture() { composingEnter.current = false; },
    onSubmitCapture(event: FormEvent<HTMLFormElement>) {
      if (composingEnter.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
  };
}
