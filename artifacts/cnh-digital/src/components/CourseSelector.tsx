import { courseCatalog } from "@/lib/driverDetails";

export interface CourseSelection { codigo: string; validade: string | null }

export default function CourseSelector({ value, onChange, disabled = false }: {
  value: CourseSelection[]; onChange: (value: CourseSelection[]) => void; disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-semibold">Cursos especializados</legend>
      <p className="text-xs text-muted-foreground">Selecione somente cursos comprovados. A validade é a do curso, não a da CNH. EAR não é um curso.</p>
      {courseCatalog.map(course => {
        const selected = value.find(item => item.codigo === course.code);
        return (
          <div key={course.code} className="space-y-2">
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-1" checked={!!selected}
                data-testid={`select-course-${course.code}`}
                onChange={e => onChange(e.target.checked ? [...value, { codigo: course.code, validade: null }] : value.filter(item => item.codigo !== course.code))} />
              <span>{course.title}{course.code === "CETPP" ? " — MOPP" : ""}</span>
            </label>
            {selected && <label className="ml-5 block text-xs text-muted-foreground">
              Validade do curso (opcional)
              <input type="date" aria-label={`Validade ${course.code}`} value={selected.validade ?? ""}
                className="mt-1 block rounded border border-border bg-muted p-2 text-sm"
                onChange={e => onChange(value.map(item => item.codigo === course.code ? { ...item, validade: e.target.value || null } : item))} />
            </label>}
          </div>
        );
      })}
      {value.length === 0 && <p className="text-xs text-muted-foreground">Nenhum curso selecionado.</p>}
    </fieldset>
  );
}
