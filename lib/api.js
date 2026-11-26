const base =
  process.env.NEXT_PUBLIC_VECTOR_API ??
  (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:8080' : '');

export async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(base + path, { cache: 'no-store', ...options });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('The vector engine is unreachable. Check the server and try again.');
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    if (!response.ok) throw new Error('The engine returned HTTP ' + response.status + '.');
    throw new Error('This address is not serving the vector API. Check your engine URL.');
  }
  const data = await response.json();
  if (data.error) throw new Error(data.error);
  if (!response.ok) throw new Error('The engine returned HTTP ' + response.status + '.');
  if (data.ok === false)
    throw new Error('This item could not be removed. Refresh the index and try again.');
  return data;
}
export function post(path, data) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}
export const latency = (us) => (us < 1000 ? us + ' μs' : (us / 1000).toFixed(2) + ' ms');
