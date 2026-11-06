// Read once and distinguish HTTP errors, empty bodies and interrupted JSON.
// Never expose an HTML gateway response (or private server data) in a toast.
export async function responseJson(response: Response, allowHttpErrors = false): Promise<any> {
  const text = await response.text();
  let data: any;
  try { data = JSON.parse(text); }
  catch {
    throw new Error(response.ok
      ? "O servidor retornou uma resposta incompleta. A operação não foi confirmada. Verifique sua conexão e tente novamente."
      : `O servidor não concluiu a solicitação (HTTP ${response.status}). Tente novamente.`);
  }
  if (!response.ok && !allowHttpErrors) throw new Error(typeof data?.error === "string" ? data.error : `Falha na solicitação (HTTP ${response.status}).`);
  return data;
}
