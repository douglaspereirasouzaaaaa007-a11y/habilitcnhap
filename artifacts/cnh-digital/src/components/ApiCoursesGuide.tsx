import { courseCatalog } from "@/lib/driverDetails";

export default function ApiCoursesGuide() {
  return <section className="rounded-xl border border-border p-4 space-y-3 text-sm">
    <h3 className="font-bold">Cursos especializados — criação e edição</h3>
    <p>Na criação, envie <code>cursos_especializados</code> junto ao CPF, nome e PDF. Para editar um cadastro existente, use <code>action: "update_courses"</code>. Não exclua nem recrie a CNH.</p>
    <ul className="list-disc pl-5 text-xs space-y-1">
      {courseCatalog.map(course => <li key={course.code}><strong>{course.code}</strong>: {course.title}{course.code === "CETPP" ? " — aceita MOPP como sinônimo" : ""}</li>)}
    </ul>
    <pre className="rounded bg-muted p-3 text-xs whitespace-pre-wrap">{JSON.stringify({
      action: "update_courses", cpf: "000.000.000-00",
      cursos_especializados: [{ codigo: "CETPP", validade: "2029-07-29" }, { codigo: "CETE", validade: null }],
    }, null, 2)}</pre>
    <p className="text-xs">A lista enviada substitui todos os cursos. Envie <code>[]</code> para remover todos. Na criação ou em <code>update_user</code>, omitir o campo preserva o comportamento anterior. Não envie <code>null</code> no lugar da lista.</p>
    <p className="text-xs">Validade opcional em AAAA-MM-DD ou DD/MM/AAAA. Datas impossíveis, códigos desconhecidos e duplicados retornam 400 sem salvar. EAR não comprova cursos. Datas e nomes dos exemplos são fictícios.</p>
    <p className="text-xs">Os cursos aparecem em Serviços para CNH → Cursos Especializados. A nova versão consulta alterações ao abrir essa tela, ao retornar ao app e a cada minuto enquanto aberta. Sessões anteriores precisam de novo login para habilitar essa consulta.</p>
    <h4 className="font-semibold">Gerenciamento do acesso</h4>
    <p className="text-xs"><code>deactivate</code> bloqueia o acesso sem excluir documentos; <code>activate</code> reativa, mas não altera uma expiração vencida; <code>renew</code> renova o acesso por dias e também reativa. Isso não muda a validade legal da CNH nem a validade dos cursos.</p>
    <p className="text-xs font-semibold">Gere uma API key no painel do dono e use x-api-key somente no backend do sistema integrador. Nunca coloque a chave no APK, navegador, prompt ou repositório. Exclusão permanente é uma ação separada e não deve ser usada para editar ou renovar.</p>
  </section>;
}
