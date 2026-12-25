import { useEffect, useState } from "react";

/** True once `text` has stopped changing for `ms`. */
export function useSettled(text: string, ms: number): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(timer);
  }, [text, ms]);
  return settled === text;
}
