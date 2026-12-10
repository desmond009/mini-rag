import { getEncoding, type Tiktoken } from "js-tiktoken";

let enc: Tiktoken | null = null;

/** cl100k_base tokenizer. It is a close proxy for the embedding model's tokenizer. */
export function tokenizer(): Tiktoken {
  if (!enc) enc = getEncoding("cl100k_base");
  return enc;
}

export const countTokens = (text: string) => tokenizer().encode(text).length;
