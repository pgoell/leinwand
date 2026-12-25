/**
 * A PNG of one slide as a person sees it, drawn by a Chromium of the server's own.
 *
 * @param origin where this server is, such as `http://localhost:4640`
 * @param version the picture shows the deck at this version or a later one
 */
export async function shoot(
  _origin: string,
  _deck: string,
  _slide: string,
  _version: number,
): Promise<Blob> {
  throw new Error("Pictures of slides are not built yet");
}

/** Closes the Chromium, if one was started. */
export async function closeCamera() {}
