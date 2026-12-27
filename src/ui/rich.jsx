// A translated sentence with one part in bold, "Target <b>60 m</b> away": where the bold part falls depends on the language.
export function rich(text, tone = '') {
  const [before, bold, after] = text.split(/<\/?b>/);
  return <>{before}<b className={tone}>{bold}</b>{after}</>;
}
