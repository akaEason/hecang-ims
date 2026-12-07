let pending: string | null = null;

export function pushToast(text: string): void {
  pending = text;
}

export function takeToast(): string | null {
  const text = pending;
  pending = null;
  return text;
}
