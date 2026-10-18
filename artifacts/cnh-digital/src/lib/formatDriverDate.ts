/** Display document dates in Brazil's calendar format, without timezone conversion. */
export function formatDriverDate(value: string | null | undefined): string {
  if (typeof value !== "string" || !value.trim()) return "—";
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(text);
  const brazilian = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (!iso && !brazilian) return "—";
  const year = Number(iso ? iso[1] : brazilian![3]);
  const month = Number(iso ? iso[2] : brazilian![2]);
  const day = Number(iso ? iso[3] : brazilian![1]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return "—";
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${String(year).padStart(4, "0")}`;
}
