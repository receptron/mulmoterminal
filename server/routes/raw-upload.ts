// What a raw upload (bytes as the body) says about itself in its headers.
import type { Request } from "express";
import { DROP_FILENAME_HEADER } from "../../common/dropUpload.js";

// The filename rides percent-encoded because a header is latin-1 and real filenames are not —
// a Japanese name sent raw arrives mangled or breaks the request outright. Undecodable means
// we simply do not know the name; the extension then comes from the content type.
export function originalFilename(req: Request): string | null {
  const raw = req.get(DROP_FILENAME_HEADER);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}
