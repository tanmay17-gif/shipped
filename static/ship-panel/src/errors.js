// Turn a thrown resolver error into { message, code, denied } for display.
export function errInfo(e, fallback) {
  const raw = String(e?.message || e || '');
  const status = e?.status ?? e?.code ?? (raw.match(/\b(4\d\d|5\d\d)\b/) || [])[1];
  const denied = Number(status) === 403 || Number(status) === 401 || /forbidden|permission|not allowed|unauthori[sz]ed|access denied/i.test(raw);
  return { message: raw || fallback, code: denied ? 'ERR-403' : status ? `ERR-${status}` : 'ERR-UNKNOWN', denied };
}
