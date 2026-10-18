import test from "node:test";
import assert from "node:assert/strict";
import { getSpecializedCourses, isProvisionalLicense } from "../../artifacts/cnh-digital/src/lib/driverDetails";

test("EAR and ordinary restrictions do not invent specialized courses", () => {
  for (const text of ["", "EAR", "EAR; A; B", "SEM MOPP", "NÃO POSSUI CURSO DE MOPP"]) {
    assert.deepEqual(getSpecializedCourses({ quadro_observacoes_cnh: text }), []);
  }
});

test("maps real course codes, deduplicates MOPP/CETPP and preserves their own dates", () => {
  const courses = getSpecializedCourses({
    quadro_observacoes_cnh: "EAR; MOPP / CETPP válido até 29/07/2029; CETCP validade: 28/06/2029; CETVE vencimento 08/07/2029; CETCI validade: 26/07/2029; CETE válido até 03/08/2029",
    data_validade: "2036-05-15",
  });
  assert.equal(courses.length, 5);
  assert.deepEqual(courses.map(c => c.code), ["CETPP", "CETCP", "CETVE", "CETCI", "CETE"]);
  assert.deepEqual(courses.map(c => c.validity), ["29/07/2029", "28/06/2029", "08/07/2029", "26/07/2029", "03/08/2029"]);
});

test("no guessed validity, including bare completion dates and impossible dates", () => {
  for (const text of ["MOPP", "MOPP 29/07/2029", "MOPP concluído em 29/07/2029", "MOPP validade 31/02/2029"]) {
    const [course] = getSpecializedCourses({ quadro_observacoes_cnh: text, data_validade: "2036-05-15" });
    assert.equal(course.code, "CETPP");
    assert.equal(course.validity, null);
  }
});

test("structured data can supply course-specific validity, without changing the input", () => {
  const input = {
    quadro_observacoes_cnh: "MOPP",
    cursos_especializados: [{ codigo: "CETPP", validade: "2029-07-29" }],
  };
  const before = JSON.stringify(input);
  assert.equal(getSpecializedCourses(input)[0].validity, "29/07/2029");
  assert.equal(JSON.stringify(input), before);
});

test("a later CNH or EAR validity must not become a course validity", () => {
  for (const text of [
    "MOPP; CNH validade: 15/05/2036",
    "MOPP; EAR válido até 15/05/2036",
    "MOPP. Documento: validade 15/05/2036",
  ]) {
    assert.deepEqual(getSpecializedCourses({ quadro_observacoes_cnh: text }).map(c => c.validity), [null]);
  }
  assert.equal(getSpecializedCourses({ quadro_observacoes_cnh: "MOPP (CETPP) - válido até 29/07/2029" })[0].validity, "29/07/2029");
});

test("PPD requires an explicit registration flag, not inferred from age or expiry", () => {
  for (const permissionario of [true, 1, "true", "Sim", "PPD", "P", "Permissão para Dirigir"]) {
    assert.equal(isProvisionalLicense({ permissionario }), true);
  }
  for (const permissionario of [false, 0, "false", "Não", "N", null, undefined, "", "definitiva"]) {
    assert.equal(isProvisionalLicense({ permissionario, data_validade: "2027-10-15" }), false);
  }
});

test("explicit course selection overrides legacy observations, including removal and clearing validity", () => {
  assert.deepEqual(getSpecializedCourses({ quadro_observacoes_cnh: "MOPP; CETE", cursos_especializados: [] }), []);
  assert.deepEqual(getSpecializedCourses({
    quadro_observacoes_cnh: "MOPP válido até 29/07/2029; CETE",
    cursos_especializados: [{ codigo: "CETPP", validade: null }],
  }).map(c => ({ code: c.code, validity: c.validity })), [{ code: "CETPP", validity: null }]);
  assert.equal(getSpecializedCourses({ quadro_observacoes_cnh: "CETE", cursos_especializados: null }).length, 1);
});
