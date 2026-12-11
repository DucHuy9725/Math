export async function requestJson(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    if (navigator.onLine === false) {
      throw new Error('Thiết bị đang mất kết nối mạng. Hãy kết nối lại rồi thử lại.');
    }
    throw new Error('Không kết nối được với backend. Hãy kiểm tra terminal và thử lại.');
  }
  let result;
  try {
    result = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    if (!response.ok && response.status >= 500) {
      throw new Error('Backend chưa phản hồi. Hãy kiểm tra terminal backend rồi thử lại.');
    }
    throw new Error('Ứng dụng nhận được phản hồi sai định dạng. Hãy thử lại.');
  }
  if (!response.ok) {
    throw new Error(result?.error || 'Yêu cầu chưa hoàn tất. Hãy thử lại.');
  }
  if (!result || typeof result !== 'object') {
    throw new Error('Ứng dụng nhận được phản hồi sai định dạng. Hãy thử lại.');
  }
  return result;
}

export function jsonRequest(method, body) {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}
