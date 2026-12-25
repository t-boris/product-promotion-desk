/** Several answers out of a fixed list, each with a box of its own. A new choice goes to the end. */
export function Checks<T extends string>({ legend, options, labels, chosen, onChange }: { legend: string; options: readonly T[]; labels: Record<T, string>; chosen: T[]; onChange: (next: T[]) => void }) {
  return (
    <fieldset className="outreach-checks">
      <legend>{legend}</legend>
      {options.map((x) => <label key={x}><input type="checkbox" checked={chosen.includes(x)} onChange={(e) => onChange(e.target.checked ? [...chosen, x] : chosen.filter((y) => y !== x))} /> <span>{labels[x]}</span></label>)}
    </fieldset>
  )
}
