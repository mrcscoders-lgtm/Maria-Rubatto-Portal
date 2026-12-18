export async function parseJsonSafe<T = Record<string, any>>(
  response: Response
): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      response.ok
        ? 'Received an unexpected response from the server.'
        : `API route error (HTTP ${response.status}). Make sure the latest api/ folder and vercel.json are pushed to GitHub.`
    );
  }
}
