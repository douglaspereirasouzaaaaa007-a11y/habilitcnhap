import test from "node:test";
import assert from "node:assert/strict";
import { buildEditUpdates } from "../../artifacts/cnh-digital/src/lib/adminEditUpdates";

test("course-only edit does not send display defaults over unrelated legacy fields", () => {
  const initial = { permissionario: false, nome: "Synthetic", numero_pgu: "", cursos_especializados: [{ codigo: "CETPP", validade: null }] };
  const current = { ...initial, cursos_especializados: [{ codigo: "CETE", validade: "2030-01-01" }] };
  assert.deepEqual(buildEditUpdates(current, initial), { cursos_especializados: current.cursos_especializados });
  assert.deepEqual(buildEditUpdates(initial, structuredClone(initial)), {});
});

test("explicit removals and changed false values remain real updates", () => {
  assert.deepEqual(buildEditUpdates(
    { nome: "", permissionario: false, cursos_especializados: [] },
    { nome: "Synthetic", permissionario: true, cursos_especializados: [{ codigo: "CETE", validade: null }] },
  ), { nome: null, permissionario: false, cursos_especializados: [] });
});
