import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCourses, issueCourseToken, readCourseToken } from "./specialized-courses";

test("normaliza todos os cursos e datas sem alterar a entrada", () => {
  const input = [{ codigo: "MOPP", validade: "29/07/2029" }, { codigo: "CETCP" }, { codigo: "CETVE", validade: null }, { codigo: "CETCI", validade: "2028-02-29" }, { codigo: "CETE", validade: "" }];
  const before = JSON.stringify(input);
  assert.deepEqual(normalizeCourses(input), [
    { codigo: "CETPP", validade: "2029-07-29" }, { codigo: "CETCP", validade: null },
    { codigo: "CETVE", validade: null }, { codigo: "CETCI", validade: "2028-02-29" }, { codigo: "CETE", validade: null },
  ]);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(normalizeCourses([]), []);
});

test("rejeita cursos desconhecidos, EAR, repetidos e validades impossíveis", () => {
  for (const input of [null, {}, "MOPP", [{ codigo: "EAR" }], [{ codigo: "MOPP" }, { codigo: "CETPP" }], [{ codigo: "CETE", validade: "2029-02-29" }], [{ codigo: "CETE", validade: "31/04/2029" }], [{ codigo: "CETE", validade: 123 }]]) {
    assert.throws(() => normalizeCourses(input));
  }
});

test("token somente de leitura rejeita alterações, expiração e entradas malformadas", () => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "synthetic-test-secret-never-for-production-123";
  try {
    const token = issueCourseToken("synthetic-user");
    assert.equal(readCourseToken(token), "synthetic-user");
    assert.equal(readCourseToken(token + "x"), null);
    assert.equal(readCourseToken("anything.😀"), null);
    assert.equal(readCourseToken("adm1.not-a-course-token.signature"), null);
    const now = Date.now;
    try {
      Date.now = () => now() + 8 * 86400000;
      assert.equal(readCourseToken(token), null);
    } finally { Date.now = now; }
  } finally {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  }
});
