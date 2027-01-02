/** What the bubble shows: the form writes it, the 3D scene reads it. */
export interface Said {
  /** The field being typed in, or empty for "...". */
  text: string;
  /** How many messages have gone out. */
  sent: number;
}

let said: Said = { text: "", sent: 0 };

export const getSaid = () => said;
export const setText = (text: string) => void (said = { ...said, text });
export const setSent = () => void (said = { text: "", sent: said.sent + 1 });
