import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { SecurityLogs } from "@/components/SecurityLogs";
import { AbuseCleanup } from "@/components/AbuseCleanup";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { processPdf, renderPdfPreview, CropCoordinates } from "@/lib/pdfProcessor";
import { downloadOriginalPdf, getEffectiveExpiresAt, getPrimaryStoragePath, isDemoUser as isDemoCnhUser, validateImageUrl } from "@/lib/cnhStorage";
import { toast } from "sonner";
import { Progress } from "@/components/ui/progress";
import {
  Users, Plus, Trash2, Eye, EyeOff, RefreshCw, LogOut, Copy, Upload, KeyRound, CheckCircle2, AlertCircle, FileText, Loader2, Crop, Save, Download, Link2, Settings, Search, CalendarClock, Car, X, ExternalLink, Pencil
} from "lucide-react";
import CropMatrixEditor from "@/components/CropMatrixEditor";
import CourseSelector, { type CourseSelection } from "@/components/CourseSelector";
import { getSpecializedCourses } from "@/lib/driverDetails";
import ApiCoursesGuide from "@/components/ApiCoursesGuide";
import { buildEditUpdates } from "@/lib/adminEditUpdates";

interface CnhUser {
  id: string;
  username: string;
  nome: string;
  cpf: string;
  sexo: string;
  categoria: string;
  uf_emissao: string;
  data_validade: string;
  data_emissao: string;
  registro: string;
  // Flags booleanas da lista (sem o blob base64 — carregado lazy via get_user)
  has_image_front?: boolean;
  has_image_back?: boolean;
  has_image_detail?: boolean;
  has_image_qrcode?: boolean;
  // Imagens completas, preenchidas após loadUserImages()
  image_front?: string | null;
  image_back?: string | null;
  image_detail?: string | null;
  image_qrcode?: string | null;
  plain_password: string | null;
  created_at: string;
  expires_at: string | null;
  veiculos?: any[] | null;
}

function isDemo(user: CnhUser): boolean {
  return isDemoCnhUser(user);
}

function getDemoTimeLeft(user: CnhUser): { expired: boolean; label: string } {
  const expiresAt = getEffectiveExpiresAt(user);
  if (!expiresAt) return { expired: false, label: "" };
  const diff = expiresAt.getTime() - Date.now();
  if (diff <= 0) return { expired: true, label: "Expirada" };
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return { expired: false, label: `${mins}m${secs.toString().padStart(2, "0")}s` };
}

function formatCpf(value: string): string {
  const n = value.replace(/\D/g, "").slice(0, 11);
  if (n.length <= 3) return n;
  if (n.length <= 6) return `${n.slice(0, 3)}.${n.slice(3)}`;
  if (n.length <= 9) return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6)}`;
  return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("pt-BR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function getCnhStatusInfo(user: CnhUser): { label: string; expired: boolean; daysLeft: number | null } {
  const expiresAt = (user as any).expires_at ? new Date((user as any).expires_at) : null;
  if (!expiresAt) return { label: "Sem validade", expired: false, daysLeft: null };
  const diffMs = expiresAt.getTime() - Date.now();
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (diffMs <= 0) return { label: "Expirada", expired: true, daysLeft: days };
  return { label: `${days} dia(s) restantes`, expired: false, daysLeft: days };
}

const AdminDashboard = () => {
  const navigate = useNavigate();
  const [users, setUsers] = useState<CnhUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  // Modal de edição de CNH
  const [editingUser, setEditingUser] = useState<CnhUser | null>(null);
  const [editForm, setEditForm] = useState<Record<string, any>>({});
  const editInitialRef = useRef<Record<string, unknown>>({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Imagens lazy-loaded por user_id (não vêm na lista para evitar resposta de 12MB)
  const [loadedImages, setLoadedImages] = useState<Record<string, {
    image_front: string|null; image_back: string|null;
    image_detail: string|null; image_qrcode: string|null;
  }>>({});
  const [creating, setCreating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState("");
  const [newCpf, setNewCpf] = useState("");
  const [newNome, setNewNome] = useState("");
  const [newSexo, setNewSexo] = useState("");
  const [newUfEmissao, setNewUfEmissao] = useState("");
  const [newCategoria, setNewCategoria] = useState("");
  const [newDataEmissao, setNewDataEmissao] = useState("");
  const [newDataValidade, setNewDataValidade] = useState("");
  const [newCourses, setNewCourses] = useState<CourseSelection[]>([]);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [lastCreated, setLastCreated] = useState<{ cpf: string; password: string } | null>(null);
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
  const [userPasswords, setUserPasswords] = useState<Record<string, string>>({});
  const [processingUser, setProcessingUser] = useState<string | null>(null);
  const reprocessInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [serverSearch, setServerSearch] = useState(""); // valor debounced que vai ao servidor
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [renewingUser, setRenewingUser] = useState<string | null>(null);

  // Crop matrix state
  const [cropCoords, setCropCoords] = useState<CropCoordinates>({
    front_x: 5, front_y: 7, front_w: 41, front_h: 21.5,
    back_x: 5, back_y: 28.5, back_w: 41, back_h: 21.5,
    detail_x: 5, detail_y: 50.5, detail_w: 41, detail_h: 21.5,
    qr_x: 54.5, qr_y: 9.5, qr_w: 36, qr_h: 26,
  });
  const [matrixPage1, setMatrixPage1] = useState<string | null>(null);
  const [matrixPage2, setMatrixPage2] = useState<string | null>(null);
  const [savingCrop, setSavingCrop] = useState(false);
  const [activeTab, setActiveTab] = useState<"create" | "matrix" | "users" | "backup" | "api" | "settings" | "security">("create");
  const [adminOldPassword, setAdminOldPassword] = useState("");
  const [adminNewPassword, setAdminNewPassword] = useState("");
  const [adminConfirmPassword, setAdminConfirmPassword] = useState("");
  const [adminNewPin, setAdminNewPin] = useState("");
  const [adminConfirmPin, setAdminConfirmPin] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [repairingCrops, setRepairingCrops] = useState(false);

  const adminCreds = {
    admin_username: sessionStorage.getItem("admin_username") || "",
  };

  const isFirstSearchRender = useRef(true);
  const autoProcessingRef = useRef(false);
  const checkedImageUsersRef = useRef<Set<string>>(new Set());
  const repairAttemptedUsersRef = useRef<Set<string>>(new Set());
  const [invalidImageUsers, setInvalidImageUsers] = useState<Record<string, boolean>>({});
  const [cropLoaded, setCropLoaded] = useState(false);
  const [tick, setTick] = useState(0); // For demo timer re-render
  const cleaningExpiredDemoRef = useRef(false);
  const [veiculosUser, setVeiculosUser] = useState<CnhUser | null>(null);
  const [veiculosList, setVeiculosList] = useState<any[]>([]);
  const [veiculosLoading, setVeiculosLoading] = useState(false);
  const [veiculoForm, setVeiculoForm] = useState({
    marca_modelo: "", placa: "", renavam: "", tipo: "", combustivel: "",
    ano_fabricacao: "", ano_modelo: "", cor: "", ultimo_licenciamento: "", crv_seguranca: "",
  });
  const [veiculoPdf, setVeiculoPdf] = useState<File | null>(null);
  const [savingVeiculo, setSavingVeiculo] = useState(false);
  const [editingVeiculoId, setEditingVeiculoId] = useState<string | null>(null);

  const emptyVeiculoForm = {
    marca_modelo: "", placa: "", renavam: "", tipo: "", combustivel: "",
    ano_fabricacao: "", ano_modelo: "", cor: "", ultimo_licenciamento: "", crv_seguranca: "",
  };

  const resetVeiculoForm = () => {
    setVeiculoForm(emptyVeiculoForm);
    setVeiculoPdf(null);
    setEditingVeiculoId(null);
  };

  const openVeiculos = async (user: CnhUser) => {
    setVeiculosUser(user);
    setVeiculosList(Array.isArray(user.veiculos) ? user.veiculos : []);
    resetVeiculoForm();
    try {
      setVeiculosLoading(true);
      const data = await adminCall("list_veiculos", { user_id: user.id });
      setVeiculosList(data.veiculos || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setVeiculosLoading(false);
    }
  };

  const handleSaveVeiculo = async () => {
    if (!veiculosUser) return;
    if (!veiculoForm.marca_modelo || !veiculoForm.placa) {
      toast.error("Preencha ao menos marca/modelo e placa");
      return;
    }
    try {
      setSavingVeiculo(true);
      let crlv_pdf_base64: string | undefined;
      if (veiculoPdf) {
        crlv_pdf_base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const s = String(reader.result || "");
            resolve(s.replace(/^data:application\/pdf;base64,/, ""));
          };
          reader.onerror = reject;
          reader.readAsDataURL(veiculoPdf);
        });
      }
      const data = editingVeiculoId
        ? await adminCall("update_veiculo", {
            user_id: veiculosUser.id,
            veiculo_id: editingVeiculoId,
            veiculo: { ...veiculoForm, ...(crlv_pdf_base64 ? { crlv_pdf_base64 } : {}) },
          })
        : await adminCall("add_veiculo", {
            user_id: veiculosUser.id,
            veiculo: { ...veiculoForm, crlv_pdf_base64 },
          });
      setVeiculosList(data.veiculos || []);
      setUsers(prev => prev.map(u => u.id === veiculosUser.id ? { ...u, veiculos: data.veiculos || [] } : u));
      resetVeiculoForm();
      toast.success(editingVeiculoId ? "Veículo atualizado" : "Veículo adicionado");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingVeiculo(false);
    }
  };

  const handleEditVeiculo = (veiculo: any) => {
    setEditingVeiculoId(String(veiculo.id));
    setVeiculoForm({
      marca_modelo: veiculo.marca_modelo || "",
      placa: veiculo.placa || "",
      renavam: veiculo.renavam || "",
      tipo: veiculo.tipo || "",
      combustivel: veiculo.combustivel || "",
      ano_fabricacao: veiculo.ano_fabricacao || "",
      ano_modelo: veiculo.ano_modelo || "",
      cor: veiculo.cor || "",
      ultimo_licenciamento: veiculo.ultimo_licenciamento || "",
      crv_seguranca: veiculo.crv_seguranca || "",
    });
    setVeiculoPdf(null);
  };

  const handleDeleteVeiculo = async (veiculo_id: string) => {
    if (!veiculosUser) return;
    if (!confirm("Remover este veículo?")) return;
    try {
      const data = await adminCall("delete_veiculo", { user_id: veiculosUser.id, veiculo_id });
      setVeiculosList(data.veiculos || []);
      setUsers(prev => prev.map(u => u.id === veiculosUser.id ? { ...u, veiculos: data.veiculos || [] } : u));
      toast.success("Veículo removido");
    } catch (err: any) {
      toast.error(err.message);
    }
  };


  // Timer to update demo countdown every second
  useEffect(() => {
    const hasDemos = users.some(u => isDemo(u));
    if (!hasDemos) return;
    const interval = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(interval);
  }, [users]);

  // Debounce: quando searchQuery muda, espera 400ms e dispara busca no servidor
  useEffect(() => {
    const timer = setTimeout(() => {
      setServerSearch(searchQuery.trim());
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Quando serverSearch muda após o mount, recarrega do início (sem append)
  useEffect(() => {
    if (isFirstSearchRender.current) {
      isFirstSearchRender.current = false;
      return; // carga inicial controlada pelo useEffect principal abaixo
    }
    fetchUsers({ search: serverSearch, offset: 0, append: false });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverSearch]);

  // Auto-retry em background quando fetchError fica ativo
  useEffect(() => {
    if (!fetchError) return;
    const id = window.setInterval(() => {
      fetchUsers({ retries: 1, delayMs: 500 });
    }, 8000);
    return () => window.clearInterval(id);
  }, [fetchError]);

  useEffect(() => {
    if (!adminCreds.admin_username) {
      navigate("/admin-secreto-cnh-m3tr4lh4");
      return;
    }
    // Load crop template FIRST, then users, to avoid race condition
    (async () => {
      await fetchCropTemplate();
      setCropLoaded(true);
      await fetchUsers();
    })();

    // Realtime — patch em memória em vez de refetch (evita travamento com muitas CNHs)
    let refetchTimer: number | null = null;
    const scheduleRefetch = () => {
      if (refetchTimer) return;
      refetchTimer = window.setTimeout(() => {
        refetchTimer = null;
        fetchUsers();
      }, 3000);
    };

    const channel = supabase
      .channel('cnh-users-changes')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'cnh_users' },
        (payload: any) => {
          const updated = payload?.new;
          if (!updated?.id) return scheduleRefetch();
          setUsers((prev) => {
            const idx = prev.findIndex((u) => u.id === updated.id);
            if (idx < 0) return prev;
            const next = prev.slice();
            next[idx] = { ...next[idx], ...updated };
            return next;
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'cnh_users' },
        () => scheduleRefetch()
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'cnh_users' },
        (payload: any) => {
          const oldId = payload?.old?.id;
          if (!oldId) return scheduleRefetch();
          setUsers((prev) => prev.filter((u) => u.id !== oldId));
        }
      )
      .subscribe();

    return () => {
      if (refetchTimer) window.clearTimeout(refetchTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  // Auto-process missing/blank CNH images only AFTER crop template is loaded
  useEffect(() => {
    if (!cropLoaded) return;
    if (autoProcessingRef.current) return;
    if (users.length === 0) return;

    autoProcessingRef.current = true;
    (async () => {
      for (const user of users) {
        const imgs = loadedImages[user.id];
        const hasAllImages = imgs
          ? Boolean(imgs.image_front && imgs.image_back && imgs.image_detail && imgs.image_qrcode)
          : Boolean(user.has_image_front && user.has_image_back && user.has_image_detail && user.has_image_qrcode);
        let mustRepair = !hasAllImages || invalidImageUsers[user.id];

        if (!mustRepair) continue;
        if (repairAttemptedUsersRef.current.has(user.id)) continue;
        repairAttemptedUsersRef.current.add(user.id);
        try {
          const repaired = await handleProcessPending(user);
          if (repaired) {
            checkedImageUsersRef.current.delete(user.id);
            setInvalidImageUsers((prev) => {
              const next = { ...prev };
              delete next[user.id];
              return next;
            });
          }
        } catch (err) {
          console.error("Auto-process failed for", user.cpf, err);
        }
      }
      autoProcessingRef.current = false;
    })();
  }, [users, cropLoaded, invalidImageUsers]);

  useEffect(() => {
    const hasExpiredDemo = users.some((user) => isDemo(user) && getDemoTimeLeft(user).expired);
    if (!hasExpiredDemo || cleaningExpiredDemoRef.current) return;

    cleaningExpiredDemoRef.current = true;
    (async () => {
      try {
        const { data } = await supabase.functions.invoke("cleanup-demo-cnh", { body: {} });
        if (data?.success) await fetchUsers();
      } catch {
      } finally {
        cleaningExpiredDemoRef.current = false;
      }
    })();
  }, [users, tick]);

  const adminCall = useCallback(async (action: string, extra: Record<string, any> = {}) => {
    const token = sessionStorage.getItem("admin_token") || "";
    const { data, error } = await supabase.functions.invoke("admin-api", {
      body: { ...adminCreds, action, ...extra },
      headers: token ? { "x-admin-token": token } : {},
    });
    if (error) {
      if (data?.error?.includes("Sessão administrativa")) {
        sessionStorage.removeItem("admin_token");
        sessionStorage.removeItem("admin_password");
        navigate("/admin-secreto-cnh-m3tr4lh4");
      }
      throw new Error(data?.error || error.message || "Erro de conexão");
    }
    if (!data?.success) throw new Error(data?.error || "Erro desconhecido");
    if (data?.token && action !== "get_api_token") sessionStorage.setItem("admin_token", data.token);
    return data;
  }, [adminCreds]);

  const handleRepairInvalidCrops = async () => {
    if (repairingCrops) return;
    setRepairingCrops(true);
    try {
      const result = await adminCall("repair_invalid_crops");
      const repaired = Number(result.repaired || 0);
      const skipped = Number(result.skipped_without_pdf || 0);
      if (repaired > 0) toast.success(`${repaired} CNH(s) corrigida(s) com o PDF original.`);
      else toast.success("Nenhum recorte com PDF disponível precisava de correção.");
      if (skipped > 0) toast.warning(`${skipped} registro(s) antigo(s) sem PDF foram preservados.`);
      await fetchUsers();
    } catch (err: any) {
      toast.error(err.message || "Não foi possível corrigir os recortes.");
    } finally {
      setRepairingCrops(false);
    }
  };

  const fetchUsers = async (opts: {
    retries?: number; delayMs?: number;
    search?: string; offset?: number; append?: boolean;
  } = {}) => {
    const { retries = 3, delayMs = 3000, search = serverSearch, offset = 0, append = false } = opts;
    if (append) setLoadingMore(true);
    else { setLoading(true); setFetchError(false); }
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const data = await adminCall("list", { search_query: search, offset });
        const incoming = data.users || [];
        if (append) setUsers(prev => [...prev, ...incoming]);
        else setUsers(incoming);
        setHasMore(Boolean(data.has_more));
        setFetchError(false);
        setLoading(false);
        setLoadingMore(false);
        return;
      } catch (err: any) {
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, delayMs));
        } else {
          setFetchError(true);
          setLoading(false);
          setLoadingMore(false);
          toast.error("Não foi possível carregar as CNHs. Verifique a conexão.");
        }
      }
    }
  };

  const fetchCropTemplate = async () => {
    try {
      const data = await adminCall("get_crop_template");
      if (data.template) {
        const loaded = {
          front_x: Number(data.template.front_x ?? 0),
          front_y: Number(data.template.front_y ?? 0),
          front_w: Number(data.template.front_w ?? 100),
          front_h: Number(data.template.front_h ?? 36),
          back_x: Number(data.template.back_x ?? 0),
          back_y: Number(data.template.back_y ?? 36),
          back_w: Number(data.template.back_w ?? 100),
          back_h: Number(data.template.back_h ?? 32),
          detail_x: Number(data.template.detail_x ?? 0),
          detail_y: Number(data.template.detail_y ?? 68),
          detail_w: Number(data.template.detail_w ?? 100),
          detail_h: Number(data.template.detail_h ?? 32),
          qr_x: Number(data.template.qr_x ?? 0),
          qr_y: Number(data.template.qr_y ?? 0),
          qr_w: Number(data.template.qr_w ?? 100),
          qr_h: Number(data.template.qr_h ?? 100),
        };
        setCropCoords(loaded);
        console.log("Crop template loaded:", loaded);
      }
    } catch (err: any) {
      console.error("Failed to load crop template:", err);
    }
  };

  const handleSaveCropTemplate = async () => {
    setSavingCrop(true);
    try {
      await adminCall("save_crop_template", cropCoords);
      toast.success("Coordenadas de recorte salvas!");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingCrop(false);
    }
  };

  const handleMatrixPdfUpload = async (file: File) => {
    try {
      const result = await renderPdfPreview(file);
      setMatrixPage1(result.page1);
      setMatrixPage2(result.page2);
    } catch (err: any) {
      toast.error("Erro ao carregar preview do PDF");
    }
  };

  const handleCreate = async () => {
    if (!newCpf || !pdfFile) {
      toast.error("Preencha o CPF e selecione o PDF da CNH");
      return;
    }

    setCreating(true);
    setProgress(5);
    setProgressText("Validando e processando PDF antes de criar o login...");

    try {
      const pdfBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Falha ao ler PDF"));
        reader.readAsDataURL(pdfFile);
      });
      const createData = await adminCall("create", {
        cpf: newCpf,
        nome: newNome || newCpf,
        pdf_base64: pdfBase64,
        cursos_especializados: newCourses,
      });
      const { user_id, password } = createData;

      const updates: Record<string, string> = {};
      if (newNome) updates.nome = newNome;
      if (newSexo) updates.sexo = newSexo;
      if (newUfEmissao) updates.uf_emissao = newUfEmissao;
      if (newCategoria) updates.categoria = newCategoria;
      if (newDataEmissao) updates.data_emissao = newDataEmissao;
      if (newDataValidade) updates.data_validade = newDataValidade;

      if (Object.keys(updates).length > 0) {
        await adminCall("update_user", { user_id, updates });
      }

      // The API already saved the original and all canonical crops atomically
      // with creation. Never create a blank account while browser uploads run.
      setProgress(100);
      setProgressText("CNH criada com sucesso!");
      setLastCreated({ cpf: newCpf, password });
      setNewCpf(""); setNewNome(""); setNewSexo(""); setNewUfEmissao("");
      setNewCategoria(""); setNewDataEmissao(""); setNewDataValidade("");
      setNewCourses([]);
      setPdfFile(null);

      const fileInput = document.getElementById("pdf-upload") as HTMLInputElement;
      if (fileInput) fileInput.value = "";

      await fetchUsers();
      toast.success("CNH criada com sucesso!");
    } catch (err: any) {
      toast.error(err.message || "Erro ao criar CNH");
      setProgressText("Erro: " + (err.message || "Falha no processamento"));
    } finally {
      setTimeout(() => {
        setCreating(false);
        setProgress(0);
        setProgressText("");
      }, 3000);
    }
  };

  const handleProcessPending = async (user: CnhUser, newPdfFile?: File): Promise<boolean> => {
    // Determinar caminho de storage com múltiplos fallbacks
    let storagePath = getPrimaryStoragePath(user);
    if (!storagePath) {
      const rawCpf = (user.cpf || user.username || "").toString().replace(/\D/g, "");
      if (rawCpf) storagePath = rawCpf;
    }
    if (!storagePath && user.id) {
      storagePath = `user/${user.id}`;
    }
    if (!storagePath) {
      toast.error("Não foi possível determinar o caminho de armazenamento (CPF ausente).");
      return false;
    }

    setProcessingUser(user.id);

    try {
      let pdfBlob: Blob;
      if (newPdfFile) {
        // Sempre sobrescreve o PDF original quando o admin envia um novo arquivo
        const { error: uploadErr } = await supabase.storage
          .from("cnh-images")
          .upload(`${storagePath}/original.pdf`, newPdfFile, {
            contentType: "application/pdf",
            upsert: true,
          });
        if (uploadErr) {
          console.error("[reprocess] upload PDF error:", uploadErr);
          toast.error("Falha ao salvar PDF: " + uploadErr.message);
          setProcessingUser(null);
          return false;
        }
        pdfBlob = newPdfFile;
      } else {
        const { data: dl, error: dlErr } = await downloadOriginalPdf(user);
        if (!dl) {
          console.error("[reprocess] download PDF error:", dlErr);
          toast.error("PDF original não encontrado. Use 'Reprocessar PDF' e envie o arquivo.");
          setProcessingUser(null);
          return false;
        }
        pdfBlob = dl;
      }

      const blobs = await processPdf(pdfBlob, undefined, cropCoords);
      if (!blobs || blobs.length < 4) {
        toast.error("Não foi possível gerar os 4 recortes do PDF.");
        setProcessingUser(null);
        return false;
      }

      // Converte cada Blob para JPEG base64 e salva direto no banco.
      // NÃO usa storage de arquivo — arquivos em /tmp são efêmeros e não
      // sobrevivem a reinicializações de servidor nem funcionam em autoscale
      // com múltiplas instâncias. Base64 no banco garante disponibilidade
      // em qualquer instância, inclusive no APK Android.
      const blobToBase64 = (blob: Blob, quality = 0.85, maxDim = 1200): Promise<string> =>
        new Promise((resolve, reject) => {
          const canvas = document.createElement("canvas");
          const img = new Image();
          const url = URL.createObjectURL(blob);
          img.onload = () => {
            let { naturalWidth: w, naturalHeight: h } = img;
            if (Math.max(w, h) > maxDim) {
              if (w >= h) { h = Math.round(h * maxDim / w); w = maxDim; }
              else        { w = Math.round(w * maxDim / h); h = maxDim; }
            }
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (!ctx) { URL.revokeObjectURL(url); reject(new Error("canvas")); return; }
            ctx.drawImage(img, 0, 0, w, h);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL("image/jpeg", quality));
          };
          img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Falha ao decodificar imagem")); };
          img.src = url;
        });

      const names = ["front", "back", "detail", "qrcode"] as const;
      const imageUrls: Record<string, string> = {};
      for (let i = 0; i < 4; i++) {
        imageUrls[`image_${names[i]}`] = await blobToBase64(blobs[i]);
      }

      await adminCall("update_images", { user_id: user.id, ...imageUrls });
      checkedImageUsersRef.current.delete(user.id);
      repairAttemptedUsersRef.current.delete(user.id);
      setInvalidImageUsers((prev) => {
        const next = { ...prev };
        delete next[user.id];
        return next;
      });
      toast.success(newPdfFile ? "Novo PDF processado!" : "Imagens reprocessadas!");
      await fetchUsers();
      return true;
    } catch (err: any) {
      console.error("[reprocess] fatal:", err);
      toast.error(err.message || "Erro ao reprocessar PDF.");
      return false;
    } finally {
      setProcessingUser(null);
    }
  };

  const handleChangePassword = async (userId: string) => {
    try {
      const data = await adminCall("update_password", { user_id: userId });
      setUserPasswords((prev) => ({ ...prev, [userId]: data.password }));
      setShowPasswords((prev) => ({ ...prev, [userId]: true }));
      toast.success(`Nova senha: ${data.password}`);
      await fetchUsers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleRenewCnh = async (userId: string) => {
    setRenewingUser(userId);
    try {
      const data = await adminCall("renew", { user_id: userId, days: 60 });
      const newExpires = data?.expires_at;
      const newDate = newExpires ? new Date(newExpires).toLocaleDateString("pt-BR") : "";
      // Atualiza estado local imediatamente (sem refetch pesado)
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? { ...u, expires_at: newExpires || u.expires_at, status: "active", is_active: true }
            : u
        )
      );
      toast.success(`CNH renovada por 60 dias${newDate ? ` (até ${newDate})` : ""}`);
    } catch (err: any) {
      toast.error(err.message || "Erro ao renovar CNH");
    } finally {
      setRenewingUser(null);
    }
  };

  const handleDelete = async (userId: string) => {
    if (!confirm("Tem certeza que deseja excluir esta CNH?")) return;
    try {
      await adminCall("delete", { user_id: userId });
      toast.success("CNH excluída");
      await fetchUsers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Copiado!");
  };

  const handleOpenEdit = async (user: CnhUser) => {
    // Define o usuário parcial imediatamente (abre o modal com loading)
    setEditingUser(user);
    setEditForm({});
    setSavingEdit(true); // reusa o estado para indicar "carregando dados completos"
    try {
      const data = await adminCall("get_user_full", { user_id: user.id });
      const u = data.user ?? user;
      const initialForm = {
        nome: u.nome ?? "",
        sexo: u.sexo ?? "",
        categoria: u.categoria ?? "",
        uf_emissao: u.uf_emissao ?? "",
        data_validade: u.data_validade ?? "",
        data_emissao: u.data_emissao ?? "",
        registro: u.registro ?? "",
        data_nascimento: u.data_nascimento ?? "",
        local_emissao: u.local_emissao ?? "",
        filiacao_mae: u.filiacao_mae ?? "",
        filiacao_pai: u.filiacao_pai ?? "",
        nacionalidade: u.nacionalidade ?? "",
        localidade_nascimento: u.localidade_nascimento ?? "",
        tipo_documento: u.tipo_documento ?? "",
        numero_documento: u.numero_documento ?? "",
        orgao_expedidor: u.orgao_expedidor ?? "",
        uf_expedidor: u.uf_expedidor ?? "",
        numero_registro: u.numero_registro ?? "",
        numero_formulario_renach: u.numero_formulario_renach ?? "",
        numero_formulario_cnh: u.numero_formulario_cnh ?? "",
        primeira_habilitacao: u.primeira_habilitacao ?? "",
        municipio_expedidor: u.municipio_expedidor ?? "",
        quadro_observacoes_cnh: u.quadro_observacoes_cnh ?? "",
        numero_pgu: u.numero_pgu ?? "",
        permissionario: u.permissionario ?? false,
        cursos_especializados: getSpecializedCourses(u).map(course => ({
          codigo: course.code,
          validade: course.validity?.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1") ?? null,
        })),
      };
      editInitialRef.current = structuredClone(initialForm);
      setEditForm(initialForm);
    } catch (err: any) {
      toast.error("Erro ao carregar dados do usuário");
      setEditingUser(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingUser) return;
    setSavingEdit(true);
    try {
      const updates = buildEditUpdates(editForm, editInitialRef.current);
      if (!Object.keys(updates).length) {
        toast.success("Nenhuma alteração para salvar.");
        setEditingUser(null);
        return;
      }
      await adminCall("update_user", { user_id: editingUser.id, updates });
      // Atualiza a lista local imediatamente
      setUsers(prev => prev.map(u => u.id === editingUser.id ? { ...u, ...updates } : u));
      toast.success("Dados salvos com sucesso!");
      setEditingUser(null);
    } catch (err: any) {
      toast.error("Erro ao salvar: " + err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem("admin_username");
    sessionStorage.removeItem("admin_password");
    sessionStorage.removeItem("admin_token");
    navigate("/admin-secreto-cnh-m3tr4lh4");
  };

  // isPending usa as flags booleanas da lista (sem precisar do blob base64)
  const isPending = (u: CnhUser) => {
    const imgs = loadedImages[u.id];
    const hasFront  = imgs ? Boolean(imgs.image_front)  : (u.has_image_front  ?? Boolean(u.image_front));
    const hasBack   = imgs ? Boolean(imgs.image_back)   : (u.has_image_back   ?? Boolean(u.image_back));
    const hasDetail = imgs ? Boolean(imgs.image_detail) : (u.has_image_detail ?? Boolean(u.image_detail));
    const hasQr     = imgs ? Boolean(imgs.image_qrcode) : (u.has_image_qrcode ?? Boolean(u.image_qrcode));
    return !hasFront || !hasBack || !hasDetail || !hasQr || Boolean(invalidImageUsers[u.id]);
  };

  // Carrega imagens base64 de um usuário em background via get_user
  const loadUserImages = useCallback(async (userId: string) => {
    if (loadedImages[userId]) return;
    try {
      const data = await adminCall("get_user", { user_id: userId });
      if (data?.user) setLoadedImages(prev => ({ ...prev, [userId]: data.user }));
    } catch { /* silent */ }
  }, [loadedImages, adminCall]);

  const markImagesInvalid = useCallback((userId: string) => {
    checkedImageUsersRef.current.delete(userId);
    repairAttemptedUsersRef.current.delete(userId);
    setInvalidImageUsers((prev) => ({ ...prev, [userId]: true }));
  }, []);

  const handleThumbnailLoad = useCallback(async (userId: string, url: string) => {
    const valid = await validateImageUrl(url);
    if (!valid) markImagesInvalid(userId);
  }, [markImagesInvalid]);

  // ===== EXPORT =====
  const handleExport = async () => {
    try {
      // Busca versão completa com imagens base64 para o backup
      const fullData = await adminCall("list_full");
      const fullUsers: any[] = fullData.users || [];

      const backupData: Record<string, any> = {
        version: 3,
        exported_at: new Date().toISOString(),
        app_settings: {
          admin_username: adminCreds.admin_username,
        },
        crop_template: cropCoords,
        users: fullUsers.map((u: any) => ({
          // Identificação
          id: u.id,
          cpf: u.cpf,
          username: u.username,
          nome: u.nome,
          plain_password: userPasswords[u.id] || u.plain_password || null,
          // Dados da habilitação
          sexo: u.sexo,
          categoria: u.categoria,
          uf_emissao: u.uf_emissao,
          data_emissao: u.data_emissao,
          data_validade: u.data_validade,
          registro: u.registro,
          data_nascimento: u.data_nascimento,
          local_emissao: u.local_emissao,
          filiacao_mae: u.filiacao_mae,
          filiacao_pai: u.filiacao_pai,
          nacionalidade: u.nacionalidade,
          localidade_nascimento: u.localidade_nascimento,
          tipo_documento: u.tipo_documento,
          numero_documento: u.numero_documento,
          orgao_expedidor: u.orgao_expedidor,
          uf_expedidor: u.uf_expedidor,
          numero_registro: u.numero_registro,
          numero_formulario_renach: u.numero_formulario_renach,
          numero_formulario_cnh: u.numero_formulario_cnh,
          primeira_habilitacao: u.primeira_habilitacao,
          municipio_expedidor: u.municipio_expedidor,
          quadro_observacoes_cnh: u.quadro_observacoes_cnh,
          cursos_especializados: u.cursos_especializados,
          foto_condutor: u.foto_condutor,
          numero_pgu: u.numero_pgu,
          permissionario: u.permissionario,
          // Controle de acesso
          expires_at: u.expires_at,
          is_active: u.is_active,
          status: u.status,
          webhook_url: u.webhook_url,
          // Veículos e imagens (via list_full — inclui base64 para backup completo)
          veiculos: u.veiculos,
          image_front: u.image_front ?? null,
          image_back: u.image_back ?? null,
          image_detail: u.image_detail ?? null,
          image_qrcode: u.image_qrcode ?? null,
          pdf_base64: u.pdf_base64 ?? null,
          created_at: u.created_at,
        })),
        total_users: users.length,
        users_with_images: users.filter((u: any) => u.has_image_front && u.has_image_back && u.has_image_detail && u.has_image_qrcode).length,
        users_pending: users.filter((u: any) => !u.has_image_front || !u.has_image_back || !u.has_image_detail || !u.has_image_qrcode).length,
      };

      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup-cnh-completo-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Backup completo exportado!");
    } catch (err: any) {
      toast.error("Erro ao exportar: " + err.message);
    }
  };

  // ===== IMPORT =====
  const handleImport = async (file: File) => {
    setImporting(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data.users && !data.crop_template) {
        throw new Error("Arquivo de backup inválido — nenhum dado reconhecido.");
      }

      // Importa template de corte (opcional)
      if (data.crop_template) {
        await adminCall("save_crop_template", data.crop_template);
        setCropCoords(data.crop_template);
      }

      // Importa usuários
      let usersImported = 0;
      let usersSkipped = 0;
      if (data.users && Array.isArray(data.users)) {
        for (const u of data.users) {
          if (!u.cpf) continue;
          try {
            // Cria o usuário (falha silenciosamente se já existir)
            const createData = await adminCall("create", {
              cpf: u.cpf,
              nome: u.nome || u.cpf,
              senha: u.plain_password || undefined,
              pdf_base64: u.pdf_base64,
            });
            const userId = createData.user_id;

            // Atualiza TODOS os campos disponíveis no backup
            const updates: Record<string, any> = {};
            const allFields = [
              "sexo","categoria","uf_emissao","data_emissao","data_validade",
              "registro","data_nascimento","local_emissao","filiacao_mae","filiacao_pai",
              "nacionalidade","localidade_nascimento","tipo_documento","numero_documento",
              "orgao_expedidor","uf_expedidor","numero_registro","numero_formulario_renach",
              "numero_formulario_cnh","primeira_habilitacao","municipio_expedidor",
              "quadro_observacoes_cnh","cursos_especializados","foto_condutor","numero_pgu","permissionario",
              "expires_at","is_active","status","webhook_url","veiculos",
            ];
            for (const f of allFields) {
              if (u[f] !== undefined && u[f] !== null) updates[f] = u[f];
            }

            if (Object.keys(updates).length > 0) {
              await adminCall("update_user", { user_id: userId, updates });
            }

            // Importa imagens se presentes
            if (u.image_front && u.image_back && u.image_detail && u.image_qrcode) {
              await adminCall("update_images", {
                user_id: userId,
                image_front: u.image_front,
                image_back: u.image_back,
                image_detail: u.image_detail,
                image_qrcode: u.image_qrcode,
              });
            }

            usersImported++;
          } catch (err: any) {
            console.warn(`Usuário ${u.cpf} ignorado: ${err.message}`);
            usersSkipped++;
          }
        }
      }

      const msg = [
        data.crop_template ? "Matriz restaurada." : null,
        usersImported > 0 ? `${usersImported} usuário(s) importado(s).` : null,
        usersSkipped > 0 ? `${usersSkipped} ignorado(s) (já existem).` : null,
      ].filter(Boolean).join(" ");

      toast.success("Backup importado! " + (msg || "Nenhuma alteração."));
      await fetchCropTemplate();
      await fetchUsers();
    } catch (err: any) {
      toast.error("Erro ao importar: " + err.message);
    } finally {
      setImporting(false);
    }
  };

  // ===== API INFO =====
  const _apiBase = typeof window !== "undefined" ? window.location.origin + "/api" : "/api";
  const apiUrl = `${_apiBase}/fn/auto-process-cnh`;
  const [apiToken, setApiToken] = useState<string>("");

  useEffect(() => {
    if (activeTab !== "api" || apiToken) return;
    (async () => {
      try {
        const res = await adminCall("get_api_token");
        if (res?.token) setApiToken(res.token);
      } catch (e) {
        console.error("Falha ao buscar token API:", e);
      }
    })();
  }, [activeTab, apiToken]);

  return (
    <div className="min-h-screen bg-[hsl(220,30%,10%)]">
      <div className="relative">
        <header className="gov-header text-primary-foreground flex items-center justify-between px-4 py-4 sticky top-0 z-20">
          <div className="flex items-center gap-2">
            <Users size={22} />
            <h1 className="text-lg font-bold tracking-wider">PAINEL ADMINISTRATIVO</h1>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => fetchUsers()} className="p-2 hover:bg-primary/20 rounded-lg transition-colors" title="Atualizar">
              <RefreshCw size={18} />
            </button>
            <button onClick={handleLogout} className="p-2 hover:bg-primary/20 rounded-lg transition-colors" title="Sair">
              <LogOut size={18} />
            </button>
          </div>
        </header>
        <svg
          viewBox="0 0 1440 80"
          className="absolute bottom-0 left-0 w-full"
          preserveAspectRatio="none"
          style={{ height: '28px', marginBottom: '-1px' }}
        >
          <path
            d="M0,0 Q0,40 80,40 Q720,80 1360,40 Q1440,40 1440,0 Z"
            fill="hsl(220 80% 15%)"
          />
        </svg>
      </div>

      {/* Tab navigation */}
      <div className="flex border-b border-border bg-card sticky top-[60px] z-10 overflow-x-auto">
        {[
          { key: "create" as const, label: "Criar CNH", icon: Plus },
          { key: "matrix" as const, label: "Matriz", icon: Crop },
          { key: "users" as const, label: `CNHs (${users.length})`, icon: FileText },
          { key: "backup" as const, label: "Backup", icon: Download },
          { key: "api" as const, label: "API", icon: Link2 },
          { key: "settings" as const, label: "Config", icon: Settings },
          { key: "security" as const, label: "Auditoria", icon: FileText },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-semibold transition-colors whitespace-nowrap min-w-0 ${
              activeTab === tab.key ? "text-primary border-b-2 border-primary" : "text-muted-foreground"
            }`}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      <main className="max-w-2xl mx-auto p-4 space-y-6">
        {activeTab === "security" && <SecurityLogs load={adminCall} />}

        {/* ============ TAB: CRIAR CNH ============ */}
        {activeTab === "create" && (
          <div className="bg-card rounded-2xl p-5 shadow-lg">
            <div className="flex items-center gap-2 mb-4">
              <Plus size={20} className="text-accent" />
              <h2 className="text-base font-bold text-foreground">Criar Nova CNH</h2>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground font-semibold mb-1 block">CPF (será o login)</label>
                <input type="text" value={newCpf} onChange={(e) => setNewCpf(formatCpf(e.target.value))}
                  className="w-full bg-muted rounded-lg px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary font-mono"
                  placeholder="000.000.000-00" disabled={creating} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Nome</label>
                  <input type="text" value={newNome} onChange={(e) => setNewNome(e.target.value)}
                    className="w-full bg-muted rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="Nome completo" disabled={creating} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Sexo</label>
                  <select value={newSexo} onChange={(e) => setNewSexo(e.target.value)}
                    className="w-full bg-muted rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
                    disabled={creating}>
                    <option value="">Selecionar</option>
                    <option value="MASCULINO">MASCULINO</option>
                    <option value="FEMININO">FEMININO</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">UF Emissão</label>
                  <input type="text" value={newUfEmissao} onChange={(e) => setNewUfEmissao(e.target.value.toUpperCase())}
                    className="w-full bg-muted rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="Ex: SP" maxLength={2} disabled={creating} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Categoria</label>
                  <input type="text" value={newCategoria} onChange={(e) => setNewCategoria(e.target.value.toUpperCase())}
                    className="w-full bg-muted rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="Ex: AB" disabled={creating} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Data Emissão</label>
                  <input type="text" value={newDataEmissao} onChange={(e) => setNewDataEmissao(e.target.value)}
                    className="w-full bg-muted rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="DD/MM/AAAA" disabled={creating} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Data Validade</label>
                  <input type="text" value={newDataValidade} onChange={(e) => setNewDataValidade(e.target.value)}
                    className="w-full bg-muted rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="DD/MM/AAAA" disabled={creating} />
                </div>
              </div>

              <div>
                <CourseSelector value={newCourses} onChange={setNewCourses} disabled={creating} />
                <label className="text-xs text-muted-foreground font-semibold mb-1 mt-4 block">PDF da CNH</label>
                <label htmlFor="pdf-upload"
                  className={`flex items-center gap-3 w-full bg-muted rounded-lg px-4 py-3 cursor-pointer hover:bg-muted/80 transition-colors ${creating ? 'opacity-50 pointer-events-none' : ''}`}>
                  <Upload size={18} className="text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">
                    {pdfFile ? pdfFile.name : "Selecionar arquivo PDF"}
                  </span>
                </label>
                <input id="pdf-upload" type="file" accept=".pdf"
                  onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                  className="hidden" disabled={creating} />
              </div>

              {creating && (
                <div className="space-y-2">
                  <Progress value={progress} className="h-3" />
                  <p className="text-xs text-muted-foreground text-center font-medium">{progressText}</p>
                </div>
              )}

              {lastCreated && !creating && (
                <div className="bg-accent/10 border border-accent/30 rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-2 text-accent">
                    <CheckCircle2 size={18} />
                    <span className="text-sm font-bold">CNH Criada!</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">Login (CPF)</p>
                      <p className="font-mono font-bold text-sm">{lastCreated.cpf}</p>
                    </div>
                    <button onClick={() => copyToClipboard(lastCreated.cpf)} className="p-1.5 hover:bg-accent/10 rounded">
                      <Copy size={14} className="text-accent" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">Senha</p>
                      <p className="font-mono font-bold text-sm text-accent">{lastCreated.password}</p>
                    </div>
                    <button onClick={() => copyToClipboard(lastCreated.password)} className="p-1.5 hover:bg-accent/10 rounded">
                      <Copy size={14} className="text-accent" />
                    </button>
                  </div>
                </div>
              )}

              <button onClick={handleCreate} disabled={creating || !newCpf || !pdfFile}
                className="gov-btn w-full flex items-center justify-center gap-2 disabled:opacity-50">
                {creating ? <Loader2 size={18} className="animate-spin" /> : <><Plus size={18} /> CRIAR CNH</>}
              </button>
            </div>
          </div>
        )}

        {/* ============ TAB: MATRIZ DE RECORTE ============ */}
        {activeTab === "matrix" && (
          <div className="bg-card rounded-2xl p-5 shadow-lg space-y-4">
            <div className="flex items-center gap-2 mb-2">
              <Crop size={20} className="text-primary" />
              <h2 className="text-base font-bold text-foreground">Matriz de Recorte da CNH</h2>
            </div>

            <p className="text-xs text-muted-foreground">
              Carregue um PDF para visualizar e ajustar as regiões de recorte. As coordenadas são salvas permanentemente e aplicadas a todos os PDFs futuros.
            </p>

            <CropMatrixEditor
              page1Url={matrixPage1}
              page2Url={matrixPage2}
              coords={cropCoords}
              onChange={setCropCoords}
              onUploadPdf={handleMatrixPdfUpload}
            />

            <button onClick={handleSaveCropTemplate} disabled={savingCrop}
              className="gov-btn w-full flex items-center justify-center gap-2 disabled:opacity-50">
              {savingCrop ? <Loader2 size={18} className="animate-spin" /> : <><Save size={18} /> SALVAR COORDENADAS</>}
            </button>
          </div>
        )}

        {/* ============ TAB: USERS LIST ============ */}
        {activeTab === "users" && (
          <div className="bg-card rounded-2xl p-5 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <FileText size={20} className="text-primary" />
                <h2 className="text-base font-bold text-foreground">CNH Cadastradas ({users.length})</h2>
              </div>
            </div>

            <button
              onClick={handleRepairInvalidCrops}
              disabled={repairingCrops}
              className="w-full mb-4 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {repairingCrops ? <Loader2 size={17} className="animate-spin" /> : <FileText size={17} />}
              {repairingCrops ? "CORRIGINDO RECORTES..." : "CORRIGIR RECORTES INVÁLIDOS"}
            </button>

            {/* Search Bar */}
            <AbuseCleanup load={adminCall} onChanged={() => fetchUsers()} />
            <div className="relative mb-4">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome ou CPF..."
                className="w-full pl-9 pr-3 py-2.5 bg-muted/50 border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground px-2 py-1"
                >
                  Limpar
                </button>
              )}
            </div>

            {(() => {
              // Busca é server-side — users já chegam filtrados do servidor
              const filteredDemos = users.filter(u => isDemo(u));
              const filteredNormals = users.filter(u => !isDemo(u));
              const isSearching = searchQuery !== serverSearch; // digitando mas ainda não enviou ao servidor

              if (loading) return (
                <div className="flex items-center justify-center py-8">
                  <Loader2 size={24} className="animate-spin text-primary" />
                </div>
              );
              if (fetchError) return (
                <div className="flex flex-col items-center gap-3 py-10">
                  <p className="text-sm text-destructive text-center">Falha ao carregar CNHs. O servidor pode estar iniciando.</p>
                  <button
                    onClick={() => fetchUsers()}
                    className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition"
                  >
                    Reconectar
                  </button>
                </div>
              );
              if (users.length === 0) return (
                <div className="flex flex-col items-center gap-3 py-10">
                  <p className="text-sm text-muted-foreground text-center">
                    {serverSearch ? `Nenhuma CNH encontrada para "${serverSearch}"` : "Nenhuma CNH cadastrada"}
                  </p>
                  <button
                    onClick={() => fetchUsers()}
                    className="px-4 py-2 rounded-md bg-muted text-muted-foreground text-sm font-medium hover:opacity-80 transition"
                  >
                    Atualizar lista
                  </button>
                </div>
              );

              return (
              <>
              <div className={`space-y-6 ${isSearching ? "opacity-60 transition-opacity" : ""}`}>

                {/* Demo CNHs Section */}
                {filteredDemos.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-orange-400 uppercase tracking-wider flex items-center gap-2">
                      <AlertCircle size={14} /> CNHs de Exemplo ({filteredDemos.length})
                    </h3>
                    {filteredDemos.map((user) => {
                      const timeInfo = getDemoTimeLeft(user);
                      return (
                        <div key={user.id} className={`border rounded-xl p-4 space-y-3 ${timeInfo.expired ? 'border-destructive/50 opacity-60' : 'border-orange-500/30'}`}>
                          <div className="flex items-start justify-between">
                            <div>
                              <p className="font-mono font-bold text-sm">{user.cpf}</p>
                              <p className="text-xs text-muted-foreground">{user.nome !== user.cpf ? user.nome : ""}</p>
                              <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                                <CalendarClock size={10} /> Criada em {formatDateTime(user.created_at)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1">
                              {timeInfo.expired ? (
                                <span className="flex items-center gap-1 text-xs bg-destructive/10 text-destructive px-2 py-1 rounded-full font-bold">
                                  <AlertCircle size={12} /> Expirada
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 text-xs bg-orange-500/10 text-orange-400 px-2 py-1 rounded-full font-bold">
                                  ⏱ {timeInfo.label}
                                </span>
                              )}
                              {isPending(user) ? (
                                <span className="flex items-center gap-1 text-xs bg-yellow-500/10 text-yellow-600 px-2 py-1 rounded-full">
                                  Pendente
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 text-xs bg-accent/10 text-accent px-2 py-1 rounded-full">
                                  <CheckCircle2 size={12} />
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Senha:</span>
                            {showPasswords[user.id] ? (
                              <span className="font-mono text-xs font-bold text-accent">
                                {userPasswords[user.id] || user.plain_password || "••••••••"}
                              </span>
                            ) : (
                              <span className="font-mono text-xs text-muted-foreground">
                                {(userPasswords[user.id] || user.plain_password) ? "••••••••" : "(sem senha)"}
                              </span>
                            )}
                            <button onClick={() => setShowPasswords((prev) => ({ ...prev, [user.id]: !prev[user.id] }))} className="p-1 hover:bg-muted rounded">
                              {showPasswords[user.id] ? <EyeOff size={12} /> : <Eye size={12} />}
                            </button>
                          </div>

                          {!isPending(user) && (
                            <div className="grid grid-cols-4 gap-1" onMouseEnter={() => loadUserImages(user.id)}>
                              {(() => {
                                const imgs = loadedImages[user.id];
                                const urls = imgs
                                  ? [imgs.image_front, imgs.image_back, imgs.image_detail, imgs.image_qrcode]
                                  : [];
                                return urls.filter(Boolean).map((url, i) => (
                                  <img key={i} src={url ?? ""} alt={`CNH demo ${i}`}
                                    loading="eager" decoding="async"
                                    onLoad={() => { if (searchQuery.trim().length >= 3) handleThumbnailLoad(user.id, url ?? ""); }}
                                    onError={() => markImagesInvalid(user.id)}
                                    className="w-full h-12 object-cover rounded border border-border" />
                                ));
                              })()}
                              {!loadedImages[user.id] && (
                                <div className="col-span-4 h-8 rounded bg-muted/30 animate-pulse flex items-center justify-center text-[9px] text-muted-foreground cursor-pointer"
                                  onClick={() => loadUserImages(user.id)}>
                                  Clique para ver imagens
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex gap-2 flex-wrap">
                            {isPending(user) && (
                              <button onClick={() => handleProcessPending(user)}
                                disabled={processingUser === user.id}
                                className="flex items-center gap-1 text-xs bg-primary/10 text-primary px-3 py-1.5 rounded-lg hover:bg-primary/20 disabled:opacity-50">
                                {processingUser === user.id ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                                Processar PDF
                              </button>
                            )}
                            <input
                              type="file"
                              accept=".pdf"
                              className="hidden"
                              ref={(el) => { reprocessInputRefs.current[user.id] = el; }}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleProcessPending(user, file);
                                e.target.value = "";
                              }}
                            />
                            <button onClick={() => reprocessInputRefs.current[user.id]?.click()}
                              disabled={processingUser === user.id}
                              className="flex items-center gap-1 text-xs bg-blue-500/10 text-blue-400 px-3 py-1.5 rounded-lg hover:bg-blue-500/20 disabled:opacity-50">
                              {processingUser === user.id ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                              Reprocessar PDF
                            </button>
                            <button onClick={() => handleOpenEdit(user)}
                              className="flex items-center gap-1 text-xs bg-violet-500/10 text-violet-400 px-3 py-1.5 rounded-lg hover:bg-violet-500/20">
                              <Pencil size={12} /> Editar
                            </button>
                            <button onClick={() => copyToClipboard(`Login: ${user.cpf}\nSenha: ${userPasswords[user.id] || user.plain_password || "(sem senha)"}`)}
                              className="flex items-center gap-1 text-xs bg-muted text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/70">
                              <Copy size={12} /> Copiar
                            </button>
                            <button onClick={() => handleDelete(user.id)}
                              className="flex items-center gap-1 text-xs bg-destructive/10 text-destructive px-3 py-1.5 rounded-lg hover:bg-destructive/20">
                              <Trash2 size={12} /> Excluir
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Normal CNHs Section */}
                {filteredNormals.length > 0 && (
                  <div className="space-y-3">
                    {filteredDemos.length > 0 && (
                      <h3 className="text-xs font-bold text-primary uppercase tracking-wider flex items-center gap-2">
                        <FileText size={14} /> CNHs Normais ({filteredNormals.length})
                      </h3>
                    )}
                    {filteredNormals.map((user) => {
                      const statusInfo = getCnhStatusInfo(user);
                      return (
                      <div key={user.id} className={`border rounded-xl p-4 space-y-3 ${statusInfo.expired ? 'border-destructive/50' : 'border-border'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono font-bold text-sm">{user.cpf}</p>
                            <p className="text-xs text-muted-foreground truncate">{user.nome !== user.cpf ? user.nome : ""}</p>
                            <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                              <CalendarClock size={10} /> Criada em {formatDateTime(user.created_at)}
                            </p>
                            {(user as any).expires_at && (
                              <p className={`text-[10px] mt-0.5 flex items-center gap-1 ${statusInfo.expired ? 'text-destructive font-bold' : 'text-muted-foreground'}`}>
                                <CalendarClock size={10} /> {statusInfo.expired ? 'Expirou em' : 'Expira em'} {formatDateTime((user as any).expires_at)}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {isPending(user) ? (
                              <span className="flex items-center gap-1 text-xs bg-yellow-500/10 text-yellow-600 px-2 py-1 rounded-full">
                                <AlertCircle size={12} /> Pendente
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-xs bg-accent/10 text-accent px-2 py-1 rounded-full">
                                <CheckCircle2 size={12} /> Processada
                              </span>
                            )}
                            {statusInfo.expired ? (
                              <span className="flex items-center gap-1 text-[10px] bg-destructive/10 text-destructive px-2 py-0.5 rounded-full font-bold">
                                <AlertCircle size={10} /> Expirada
                              </span>
                            ) : statusInfo.daysLeft !== null && statusInfo.daysLeft <= 7 ? (
                              <span className="flex items-center gap-1 text-[10px] bg-orange-500/10 text-orange-400 px-2 py-0.5 rounded-full font-bold">
                                ⏱ {statusInfo.label}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">Senha:</span>
                          {showPasswords[user.id] ? (
                            <span className="font-mono text-xs font-bold text-accent">
                              {userPasswords[user.id] || user.plain_password || "••••••••"}
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-muted-foreground">
                              {(userPasswords[user.id] || user.plain_password) ? "••••••••" : "(sem senha)"}
                            </span>
                          )}
                          <button onClick={() => setShowPasswords((prev) => ({ ...prev, [user.id]: !prev[user.id] }))} className="p-1 hover:bg-muted rounded">
                            {showPasswords[user.id] ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        </div>

                        {!isPending(user) && (
                          <div className="grid grid-cols-4 gap-1" onMouseEnter={() => loadUserImages(user.id)}>
                            {(() => {
                              const imgs = loadedImages[user.id];
                              if (!imgs) return (
                                <div className="col-span-4 h-8 rounded bg-muted/30 animate-pulse flex items-center justify-center text-[9px] text-muted-foreground cursor-pointer"
                                  onClick={() => loadUserImages(user.id)}>
                                  Clique para ver imagens
                                </div>
                              );
                              return [
                                { url: imgs.image_front, label: "Frente" },
                                { url: imgs.image_back, label: "Verso" },
                                { url: imgs.image_detail, label: "Detalhe" },
                                { url: imgs.image_qrcode, label: "QR" },
                              ].map((s, i) => (
                                s.url ? (
                                  <img key={i} src={s.url} alt={`CNH ${s.label}`}
                                    loading="eager" decoding="async"
                                    className="w-full h-12 object-cover rounded border border-border bg-muted"
                                    onLoad={() => { if (searchQuery.trim().length >= 3) handleThumbnailLoad(user.id, s.url!); }}
                                    onError={(e) => {
                                      const img = e.currentTarget;
                                      if (img.src.includes("?t=") && !img.dataset.retried) {
                                        img.dataset.retried = "1";
                                        img.src = img.src.split("?")[0];
                                      } else {
                                        markImagesInvalid(user.id);
                                      }
                                    }}
                                  />
                                ) : (
                                  <div key={i} className="w-full h-12 rounded border border-dashed border-border bg-muted/40 flex items-center justify-center text-[9px] text-muted-foreground">
                                    {s.label}
                                  </div>
                                )
                              ));
                            })()}
                          </div>
                        )}

                        <div className="flex gap-2 flex-wrap">
                          {isPending(user) && (
                            <button onClick={() => handleProcessPending(user)}
                              disabled={processingUser === user.id}
                              className="flex items-center gap-1 text-xs bg-primary/10 text-primary px-3 py-1.5 rounded-lg hover:bg-primary/20 disabled:opacity-50">
                              {processingUser === user.id ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                              Processar PDF
                            </button>
                          )}
                          <input
                            type="file"
                            accept=".pdf"
                            className="hidden"
                            ref={(el) => { reprocessInputRefs.current[user.id] = el; }}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleProcessPending(user, file);
                              e.target.value = "";
                            }}
                          />
                          <button onClick={() => reprocessInputRefs.current[user.id]?.click()}
                            disabled={processingUser === user.id}
                            className="flex items-center gap-1 text-xs bg-blue-500/10 text-blue-400 px-3 py-1.5 rounded-lg hover:bg-blue-500/20 disabled:opacity-50">
                            {processingUser === user.id ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                            Reprocessar PDF
                          </button>
                          <button onClick={() => handleRenewCnh(user.id)}
                            disabled={renewingUser === user.id}
                            className="flex items-center gap-1 text-xs bg-accent/10 text-accent px-3 py-1.5 rounded-lg hover:bg-accent/20 disabled:opacity-50 font-semibold">
                            {renewingUser === user.id ? <Loader2 size={12} className="animate-spin" /> : <CalendarClock size={12} />}
                            Renovar +60d
                          </button>
                          <button onClick={() => handleChangePassword(user.id)}
                            className="flex items-center gap-1 text-xs bg-muted text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/70">
                            <KeyRound size={12} /> Nova Senha
                          </button>
                          <button onClick={() => handleOpenEdit(user)}
                            className="flex items-center gap-1 text-xs bg-violet-500/10 text-violet-400 px-3 py-1.5 rounded-lg hover:bg-violet-500/20">
                            <Pencil size={12} /> Editar
                          </button>
                          <button onClick={() => copyToClipboard(`Login: ${user.cpf}\nSenha: ${userPasswords[user.id] || user.plain_password || "(sem senha)"}`)}
                            className="flex items-center gap-1 text-xs bg-muted text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/70">
                            <Copy size={12} /> Copiar
                          </button>
                          <button onClick={() => openVeiculos(user)}
                            className="flex items-center gap-1 text-xs bg-emerald-500/10 text-emerald-500 px-3 py-1.5 rounded-lg hover:bg-emerald-500/20">
                            <Car size={12} /> Veículos ({Array.isArray(user.veiculos) ? user.veiculos.length : 0})
                          </button>
                          <button onClick={() => handleDelete(user.id)}
                            className="flex items-center gap-1 text-xs bg-destructive/10 text-destructive px-3 py-1.5 rounded-lg hover:bg-destructive/20">
                            <Trash2 size={12} /> Excluir
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Botão "Carregar mais" — paginação server-side para 20k+ CNHs */}
              {hasMore && (
                <div className="flex justify-center pt-2 pb-4">
                  <button
                    onClick={() => fetchUsers({ append: true, offset: users.length, search: serverSearch })}
                    disabled={loadingMore}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-muted text-foreground text-sm font-medium hover:bg-muted/70 disabled:opacity-50 transition"
                  >
                    {loadingMore ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    Carregar mais ({users.length} carregadas)
                  </button>
                </div>
              )}
              </>
              );
            })()}
          </div>
        )}

        {/* ============ TAB: BACKUP ============ */}
        {activeTab === "backup" && (
          <div className="bg-card rounded-2xl p-5 shadow-lg space-y-5">
            <div className="flex items-center gap-2 mb-2">
              <Download size={20} className="text-primary" />
              <h2 className="text-base font-bold text-foreground">Backup & Restauração</h2>
            </div>

            <p className="text-xs text-muted-foreground">
              Exporte todas as configurações (matriz de recorte, coordenadas, lista de usuários) para um arquivo JSON. 
              Ao fazer remix do projeto, importe o backup para restaurar tudo.
            </p>

            <div className="space-y-3">
              {/* Export */}
              <div className="border border-border rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Download size={16} className="text-accent" /> Exportar Backup
                </h3>
                <p className="text-xs text-muted-foreground">
                  Exporta a matriz de recorte atual e a lista de {users.length} usuário(s) cadastrado(s).
                </p>
                <button onClick={handleExport}
                  className="gov-btn w-full flex items-center justify-center gap-2">
                  <Download size={16} /> EXPORTAR BACKUP
                </button>
              </div>

              {/* Import */}
              <div className="border border-border rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Upload size={16} className="text-blue-400" /> Importar Backup
                </h3>
                <p className="text-xs text-muted-foreground">
                  Restaura a matriz de recorte a partir de um arquivo de backup exportado anteriormente. 
                  Os usuários existentes não são afetados.
                </p>
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  ref={importInputRef}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImport(file);
                    e.target.value = "";
                  }}
                />
                <button onClick={() => importInputRef.current?.click()} disabled={importing}
                  className="w-full flex items-center justify-center gap-2 bg-blue-500/10 text-blue-400 px-4 py-3 rounded-lg font-semibold text-sm hover:bg-blue-500/20 transition-colors disabled:opacity-50">
                  {importing ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                  {importing ? "IMPORTANDO..." : "IMPORTAR BACKUP"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============ TAB: API ============ */}
        {activeTab === "api" && (
          <div className="bg-card rounded-2xl p-5 shadow-lg space-y-5">
            <div className="flex items-center gap-2 mb-2">
              <Link2 size={20} className="text-primary" />
              <h2 className="text-base font-bold text-foreground">Integração API</h2>
            </div>
            <p className="text-xs text-muted-foreground">
              Endpoint único para seu outro sistema criar, gerenciar CNHs e receber o login gerado automaticamente.
              O servidor processa o PDF, faz os <strong>4 recortes automáticos</strong> nas posições configuradas e retorna login + senha.
            </p>
            <p className="text-xs text-muted-foreground border border-border rounded-lg p-3">
              Novos cadastros exigem PDF válido (até 20 MB) e processamento dos quatro recortes.
              Sem PDF ou com falha no processamento, a API responde 422 e não gera login.
              Limites compartilhados: 30 tentativas de criação por minuto e 500 por dia;
              120 solicitações de integração por minuto. Excesso retorna 429.
              A chave de integração não dá acesso administrativo.
            </p>

            {/* ── Endpoint + Token ── */}
            <div className="space-y-3">
              <div className="border border-border rounded-xl p-4 space-y-2">
                <label className="text-xs text-muted-foreground font-semibold block">🌐 Endpoint único</label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 bg-muted rounded-lg px-3 py-2.5 text-xs font-mono break-all select-all">{apiUrl}</code>
                  <button onClick={() => copyToClipboard(apiUrl)} className="p-2 hover:bg-muted rounded-lg shrink-0"><Copy size={16} className="text-accent" /></button>
                </div>
                <p className="text-[10px] text-muted-foreground">Todos os requests são <strong>POST</strong> neste mesmo endpoint. O campo <code>action</code> define a operação.</p>
              </div>

              <div className="border-2 border-amber-500/40 rounded-xl p-4 space-y-2 bg-amber-500/5">
                <label className="text-xs text-amber-300 font-bold block">🔐 x-api-token — header obrigatório em TODOS os requests</label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 bg-muted rounded-lg px-3 py-2.5 text-xs font-mono break-all select-all">{apiToken || "Carregando..."}</code>
                  <button onClick={() => copyToClipboard(apiToken)} disabled={!apiToken} className="p-2 hover:bg-muted rounded-lg shrink-0 disabled:opacity-40"><Copy size={16} className="text-accent" /></button>
                </div>
                <p className="text-[10px] text-amber-200/80">⚠️ Sem este token no header, a API retorna <code>401 Token de API inválido</code>. Nunca exponha publicamente.</p>
              </div>
            </div>

            {/* ── Headers padrão ── */}
            <div className="border border-border rounded-xl p-4 space-y-2">
              <label className="text-xs text-muted-foreground font-semibold block">📋 Headers obrigatórios em todos os requests</label>
              <pre className="bg-muted rounded-lg px-3 py-2.5 text-xs font-mono text-foreground/80 whitespace-pre-wrap">{`x-api-token: ${apiToken || "(seu token acima)"}
Content-Type: application/json`}</pre>
            </div>

            {/* ── CRIAR CNH NORMAL ── */}
            <ApiCoursesGuide />
            <div className="border-2 border-primary/30 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-primary">📄 CRIAR CNH — CPF real</h3>
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-3 space-y-1">
                <p className="text-xs font-bold text-blue-300">✅ Fluxo automático do servidor:</p>
                <ol className="text-xs text-blue-200/80 list-decimal pl-4 space-y-0.5">
                  <li>Recebe o PDF em base64 + dados da CNH</li>
                  <li>Busca o template de corte ativo (configurado na aba Recortes)</li>
                  <li>Renderiza o PDF a 300 DPI e faz os <strong>4 recortes automáticos</strong> (frente, verso, detalhes, QR)</li>
                  <li>Salva tudo no banco e retorna <strong>login + senha</strong></li>
                </ol>
              </div>
              <div className="bg-muted rounded-lg p-3">
                <p className="text-xs font-mono text-foreground/80 font-bold mb-1">POST {apiUrl}</p>
                <pre className="text-xs font-mono text-foreground/70 whitespace-pre-wrap">{`{
  // ── OBRIGATÓRIOS ──
  "cpf":            "000.000.000-00",   // CPF do condutor (formatado ou só dígitos)
  "nome":           "NOME COMPLETO",    // Nome completo em maiúsculas
  "pdf_base64":     "JVBERi0...",       // PDF da CNH em base64 (sem prefixo data:)

  // ── DADOS DA CNH (recomendados) ──
  "sexo":           "MASCULINO",        // MASCULINO ou FEMININO
  "categoria":      "AB",              // A, B, AB, C, D, E
  "uf_emissao":     "SP",
  "data_emissao":   "01/01/2025",      // dd/mm/aaaa
  "data_validade":  "01/01/2030",      // dd/mm/aaaa
  "data_nascimento":"01/01/1990",
  "registro":       "0000000000",
  "local_emissao":  "SAO PAULO",
  "filiacao_mae":   "NOME DA MÃE",
  "filiacao_pai":   "NOME DO PAI",
  "nacionalidade":  "BRASILEIRO",
  "duration_days":  60,                // Validade em dias (padrão: 60)

  // ── OPCIONAL: Senha do usuário no app ──
  "senha": "senhaCustom123",           // Se omitido, gera automaticamente

  // ── OPCIONAL: Imagens pré-recortadas (substitui o processamento do PDF) ──
  "image_front":   "data:image/png;base64,...",
  "image_back":    "data:image/png;base64,...",
  "image_detail":  "data:image/png;base64,...",
  "image_qrcode":  "data:image/png;base64,...",

  // ── OPCIONAL: Veículos do condutor ──
  "veiculos": [
    {
      "marca_modelo":        "HONDA/CG 160 TITAN",
      "placa":               "ABC1D23",
      "renavam":             "01234567890",
      "tipo":                "MOTOCICLETA",
      "combustivel":         "ALCOOL/GASOLINA",
      "ano_fabricacao":      "2019",
      "ano_modelo":          "2020",
      "cor":                 "VERMELHA",
      "ultimo_licenciamento":"2025",
      "crv_seguranca":       "12345678901",
      "crlv_pdf_base64":     "JVBERi0..."  // PDF do CRLV em base64
    }
  ]
}`}</pre>
              </div>
              <div className="border border-green-500/30 rounded-lg p-3 bg-green-500/5">
                <p className="text-xs font-bold text-green-400 mb-1">✅ Resposta de sucesso:</p>
                <pre className="text-xs font-mono text-green-300/80 whitespace-pre-wrap">{`{
  "success":          true,
  "user_id":          "uuid-gerado",
  "cpf":              "000.000.000-00",
  "login":            "000.000.000-00",   // CPF — usado para login no app
  "password":         "12345678",         // Senha gerada (ou a que você enviou)
  "is_demo":          false,
  "expires_at":       "2026-03-01T00:00:00Z",
  "expires_in_days":  60,
  "images_processed": true,               // true = recortes feitos automaticamente do PDF
  "message":          "CNH criada com sucesso. Válida por 60 dias. Imagens recortadas automaticamente do PDF."
}`}</pre>
              </div>
              <button onClick={() => copyToClipboard(`POST ${apiUrl}\nx-api-token: ${apiToken}\nContent-Type: application/json\n\n{\n  "cpf": "000.000.000-00",\n  "nome": "NOME COMPLETO",\n  "pdf_base64": "JVBERi0...",\n  "sexo": "MASCULINO",\n  "categoria": "AB",\n  "uf_emissao": "SP",\n  "data_emissao": "01/01/2025",\n  "data_validade": "01/01/2030",\n  "duration_days": 60\n}`)}
                className="w-full flex items-center justify-center gap-2 bg-muted text-foreground px-4 py-2 rounded-lg font-semibold text-xs hover:bg-muted/70">
                <Copy size={14} /> COPIAR EXEMPLO COMPLETO
              </button>
            </div>

            {/* ── CNH DEMO ── */}
            <div className="border-2 border-orange-500/40 rounded-xl p-4 space-y-3 bg-orange-500/5">
              <h3 className="text-sm font-bold text-orange-400">🧪 CRIAR CNH DEMO (temporária)</h3>
              <div className="bg-orange-500/10 border border-orange-500/20 rounded-lg p-3 space-y-1">
                <p className="text-xs font-bold text-orange-300">Regras da CNH Demo:</p>
                <ul className="text-xs text-orange-200/80 list-disc pl-4 space-y-0.5">
                  <li>CPF fixo: <code className="bg-orange-500/20 px-1 rounded">123.456.789-10</code></li>
                  <li>O que diferencia cada demo é a <strong>senha</strong> — cada senha = uma CNH independente</li>
                  <li>Validade: <strong>30 minutos</strong> — depois o usuário é deslogado e a CNH excluída</li>
                  <li>Podem existir várias demos simultâneas (cada uma com senha diferente)</li>
                </ul>
              </div>
              <div className="bg-muted rounded-lg p-3">
                <p className="text-xs font-mono text-foreground/80 font-bold mb-1">POST {apiUrl}</p>
                <pre className="text-xs font-mono text-foreground/70 whitespace-pre-wrap">{`{
  "cpf":         "123.456.789-10",    // CPF fixo de demo
  "nome":        "NOME DO EXEMPLO",
  "pdf_base64":  "JVBERi0...",
  "senha":       "senhaUnica123",     // Omita para gerar automaticamente
  "sexo":        "MASCULINO",
  "categoria":   "AB",
  "uf_emissao":  "SP",
  "webhook_url": "https://seusite.com/webhook"  // Notificação ao expirar
}`}</pre>
              </div>
              <div className="border border-green-500/30 rounded-lg p-3 bg-green-500/5">
                <p className="text-xs font-bold text-green-400 mb-1">✅ Resposta:</p>
                <pre className="text-xs font-mono text-green-300/80 whitespace-pre-wrap">{`{
  "success":            true,
  "user_id":            "uuid-da-demo",
  "login":              "123.456.789-10",
  "password":           "senhaUnica123",
  "is_demo":            true,
  "expires_at":         "2025-01-01T00:30:00Z",
  "expires_in_minutes": 30,
  "images_processed":   true,
  "message":            "CNH de exemplo criada com sucesso. Válida por 30 minutos."
}`}</pre>
              </div>
              <div className="border border-orange-500/20 rounded-lg p-3 bg-orange-500/5">
                <p className="text-xs font-bold text-orange-300 mb-1">🔔 Webhook de expiração (POST automático):</p>
                <pre className="text-xs font-mono text-orange-200/70 whitespace-pre-wrap">{`POST https://seusite.com/webhook
Content-Type: application/json

{
  "event":      "demo_cnh_expired",
  "user_id":    "uuid-da-demo",
  "cpf":        "123.456.789-10",
  "password":   "senhaUnica123",
  "expired_at": "2025-01-01T00:30:00Z"
}`}</pre>
              </div>
            </div>

            {/* ── AÇÕES DE GERENCIAMENTO ── */}
            <div className="border border-border rounded-xl p-4 space-y-4">
              <h3 className="text-sm font-bold text-foreground">⚡ Ações de gerenciamento</h3>
              <p className="text-[11px] text-muted-foreground">Todos os requests abaixo usam o mesmo endpoint e precisam do header <code>x-api-token</code>.</p>

              {[
                {
                  emoji: "📚", label: "Consultar cursos cadastrados",
                  req: `{ "action": "get_courses", "cpf": "000.000.000-00" }`,
                  res: `{ "success": true, "cursos_especializados": [{"codigo":"CETPP","validade":"2029-07-29"}] }`,
                },
                {
                  emoji: "📚", label: "Adicionar, editar ou remover cursos de uma CNH existente",
                  req: `{\n  "action": "update_courses",\n  "cpf": "000.000.000-00",\n  "cursos_especializados": [\n    {"codigo":"CETPP","validade":"2029-07-29"},\n    {"codigo":"CETCP","validade":null}\n  ]\n}`,
                  res: `{ "success": true, "message": "Cursos atualizados. Documentos e login preservados." }`,
                },
                {
                  emoji: "🔁", label: "REENVIAR PDF — reprocessar imagens de CNH já criada",
                  req: `{\n  "action": "reprocess_by_cpf",\n  "cpf": "000.000.000-00",\n  "pdf_base64": "JVBERi0..."\n}`,
                  res: `{ "success": true, "cpf": "000.000.000-00", "images_processed": true, "message": "Imagens reprocessadas e salvas com sucesso." }`,
                },
                {
                  emoji: "🗑️", label: "Excluir CNH",
                  req: `{ "action": "delete", "cpf": "000.000.000-00" }`,
                  res: `{ "success": true, "message": "CNH do CPF 000.000.000-00 excluída com sucesso." }`,
                },
                {
                  emoji: "⛔", label: "Desativar CNH (bloqueio temporário)",
                  req: `{ "action": "deactivate", "cpf": "000.000.000-00" }`,
                  res: `{ "success": true, "message": "CNH do CPF 000.000.000-00 desativada." }`,
                },
                {
                  emoji: "✅", label: "Reativar CNH",
                  req: `{ "action": "activate", "cpf": "000.000.000-00" }`,
                  res: `{ "success": true, "message": "CNH do CPF 000.000.000-00 reativada." }`,
                },
                {
                  emoji: "🔄", label: "Renovar validade",
                  req: `{ "action": "renew", "cpf": "000.000.000-00", "days": 60 }`,
                  res: `{ "success": true, "expires_at": "2026-09-01T...", "expires_in_days": 60, "message": "CNH renovada por 60 dias." }`,
                },
                {
                  emoji: "📋", label: "Consultar status",
                  req: `{ "action": "status", "cpf": "000.000.000-00" }`,
                  res: `{ "success": true, "cpf": "000.000.000-00", "is_active": true, "status": "active", "expires_at": "2026-..." }`,
                },
                {
                  emoji: "🔑", label: "Atualizar senha do usuário no app",
                  req: `{ "action": "update_password", "cpf": "000.000.000-00", "new_password": "novaSenha123" }`,
                  res: `{ "success": true, "message": "Senha atualizada com sucesso." }`,
                },
                {
                  emoji: "✏️", label: "Atualizar dados da CNH",
                  req: `{ "action": "update_user", "cpf": "000.000.000-00", "updates": { "nome": "NOVO NOME", "categoria": "E" } }`,
                  res: `{ "success": true, "message": "Dados atualizados com sucesso." }`,
                },
                {
                  emoji: "🚗", label: "Adicionar / atualizar veículo (CRLV)",
                  req: `{\n  "action": "add_veiculo",\n  "cpf": "000.000.000-00",\n  "veiculos": [\n    {\n      "marca_modelo": "HONDA/CG 160 TITAN",\n      "placa": "ABC1D23",\n      "renavam": "01234567890",\n      "tipo": "MOTOCICLETA",\n      "combustivel": "ALCOOL/GASOLINA",\n      "ano_fabricacao": "2019",\n      "ano_modelo": "2020",\n      "cor": "VERMELHA",\n      "ultimo_licenciamento": "2025",\n      "crv_seguranca": "12345678901",\n      "crlv_pdf_base64": "JVBERi0..."\n    }\n  ]\n}`,
                  res: `{ "success": true, "total_veiculos": 1, "message": "Veículo(s) adicionado(s)/atualizado(s) com sucesso." }`,
                },
                {
                  emoji: "🚘", label: "Listar veículos da CNH",
                  req: `{ "action": "list_veiculos", "cpf": "000.000.000-00" }`,
                  res: `{ "success": true, "total_veiculos": 1, "veiculos": [{ "id": "id-do-veiculo", "placa": "ABC1D23", "renavam": "01234567890", "marca_modelo": "HONDA/CG 160 TITAN", "crlv_url": "/api/storage/cnh-users/.../crlv" }] }`,
                },
                {
                  emoji: "✏️", label: "Editar informações de um veículo",
                  req: `{\n  "action": "update_veiculo",\n  "cpf": "000.000.000-00",\n  "veiculo_id": "id-do-veiculo",\n  "veiculo": {\n    "placa": "ABC1D23",\n    "renavam": "01234567890",\n    "marca_modelo": "HONDA/CG 160 TITAN",\n    "cor": "PRETA",\n    "tipo": "MOTOCICLETA",\n    "combustivel": "FLEX",\n    "ano_fabricacao": "2019",\n    "ano_modelo": "2020",\n    "ultimo_licenciamento": "2026",\n    "crv_seguranca": "12345678901"\n  }\n}`,
                  res: `{ "success": true, "veiculo": { "id": "id-do-veiculo", "placa": "ABC1D23", "cor": "PRETA" }, "message": "Veículo atualizado com sucesso." }`,
                },
                {
                  emoji: "🗑️", label: "Remover um veículo",
                  req: `{ "action": "delete_veiculo", "cpf": "000.000.000-00", "veiculo_id": "id-do-veiculo" }`,
                  res: `{ "success": true, "total_veiculos": 0, "message": "Veículo removido com sucesso." }`,
                },
              ].map((item, idx) => (
                <div key={idx} className="border border-border/50 rounded-lg p-3 space-y-2">
                  <p className="text-xs font-bold text-foreground">{item.emoji} {item.label}</p>
                  <div className="grid grid-cols-1 gap-2">
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">Request body:</p>
                      <pre className="bg-muted rounded px-2 py-1.5 text-xs font-mono text-foreground/70 whitespace-pre-wrap">{item.req}</pre>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground mb-1">Resposta:</p>
                      <pre className="bg-green-500/5 border border-green-500/20 rounded px-2 py-1.5 text-xs font-mono text-green-300/80 whitespace-pre-wrap">{item.res}</pre>
                    </div>
                  </div>
                  <button onClick={() => copyToClipboard(`POST ${apiUrl}\nx-api-token: ${apiToken}\nContent-Type: application/json\n\n${item.req}`)}
                    className="text-[10px] flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
                    <Copy size={10} /> Copiar request
                  </button>
                </div>
              ))}
            </div>

            {/* ── Erros comuns ── */}
            <div className="border border-red-500/20 rounded-xl p-4 space-y-2 bg-red-500/5">
              <h3 className="text-xs font-bold text-red-400">❌ Respostas de erro</h3>
              <div className="space-y-2">
                {[
                  { status: "401", desc: "Token inválido ou ausente", body: `{ "success": false, "error": "Token de API inválido. Envie o header 'x-api-token' correto." }` },
                  { status: "400", desc: "Campo obrigatório faltando", body: `{ "success": false, "error": "O campo 'cpf' é obrigatório." }` },
                  { status: "409", desc: "CPF já possui CNH ativa", body: `{ "success": false, "error": "O CPF 000.000.000-00 já possui uma CNH ativa. Use action 'delete' ou 'renew' antes de criar uma nova." }` },
                  { status: "404", desc: "CPF não encontrado (ações de gerenciamento)", body: `{ "success": false, "error": "CPF 000.000.000-00 não encontrado." }` },
                  { status: "500", desc: "Erro interno (ex: PDF inválido)", body: `{ "success": false, "error": "mensagem do erro técnico" }` },
                ].map((e, i) => (
                  <div key={i} className="bg-muted rounded p-2">
                    <p className="text-[10px] font-bold text-red-400">HTTP {e.status} — {e.desc}</p>
                    <pre className="text-[10px] font-mono text-foreground/60 whitespace-pre-wrap mt-1">{e.body}</pre>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        {/* ============ TAB: SETTINGS ============ */}
        {activeTab === "settings" && (
          <div className="bg-card rounded-2xl p-5 shadow-lg space-y-5">
            <div className="flex items-center gap-2 mb-2">
              <Settings size={20} className="text-primary" />
              <h2 className="text-base font-bold text-foreground">Configurações do Admin</h2>
            </div>

            {/* Change Password */}
            <div className="border border-border rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <KeyRound size={16} className="text-accent" /> Alterar Senha
              </h3>
              <div className="space-y-2">
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Senha Atual</label>
                  <input
                    type="password"
                    value={adminOldPassword}
                    onChange={(e) => setAdminOldPassword(e.target.value)}
                    className="w-full bg-muted rounded-lg px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="••••••••"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Nova Senha</label>
                  <input
                    type="password"
                    value={adminNewPassword}
                    onChange={(e) => setAdminNewPassword(e.target.value)}
                    className="w-full bg-muted rounded-lg px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="••••••••"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Confirmar Nova Senha</label>
                  <input
                    type="password"
                    value={adminConfirmPassword}
                    onChange={(e) => setAdminConfirmPassword(e.target.value)}
                    className="w-full bg-muted rounded-lg px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary"
                    placeholder="••••••••"
                  />
                </div>
                <button
                  disabled={savingSettings || !adminOldPassword || !adminNewPassword || !adminConfirmPassword}
                  onClick={async () => {
                    if (adminNewPassword !== adminConfirmPassword) {
                      toast.error("As senhas não coincidem");
                      return;
                    }
                    if (adminNewPassword.length < 12 || adminNewPassword.length > 72) {
                      toast.error("A nova senha deve ter entre 12 e 72 caracteres");
                      return;
                    }
                    setSavingSettings(true);
                    try {
                      await adminCall("update_admin_password", { old_password: adminOldPassword, new_password: adminNewPassword });
                      sessionStorage.removeItem("admin_password");
                      toast.success("Senha alterada com sucesso!");
                      setAdminOldPassword("");
                      setAdminNewPassword("");
                      setAdminConfirmPassword("");
                    } catch (err: any) {
                      toast.error(err.message);
                    } finally {
                      setSavingSettings(false);
                    }
                  }}
                  className="gov-btn w-full flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {savingSettings ? <Loader2 size={16} className="animate-spin" /> : "ALTERAR SENHA"}
                </button>
              </div>
            </div>

            {/* Change PIN */}
            <div className="border border-border rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <KeyRound size={16} className="text-primary" /> Alterar PIN de Acesso
              </h3>
              <div className="space-y-2">
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Novo PIN (4-6 dígitos)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={adminNewPin}
                    onChange={(e) => setAdminNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="w-full bg-muted rounded-lg px-4 py-4 text-center text-2xl font-bold tracking-[0.5em] outline-none focus:ring-2 focus:ring-primary"
                    placeholder="••••"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground font-semibold mb-1 block">Confirmar PIN</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={adminConfirmPin}
                    onChange={(e) => setAdminConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="w-full bg-muted rounded-lg px-4 py-4 text-center text-2xl font-bold tracking-[0.5em] outline-none focus:ring-2 focus:ring-primary"
                    placeholder="••••"
                  />
                </div>
                <button
                  disabled={savingSettings || adminNewPin.length < 4 || !adminConfirmPin}
                  onClick={async () => {
                    if (adminNewPin !== adminConfirmPin) {
                      toast.error("Os PINs não coincidem");
                      return;
                    }
                    setSavingSettings(true);
                    try {
                      await adminCall("update_admin_pin", { new_pin: adminNewPin });
                      toast.success("PIN alterado com sucesso!");
                      setAdminNewPin("");
                      setAdminConfirmPin("");
                    } catch (err: any) {
                      toast.error(err.message);
                    } finally {
                      setSavingSettings(false);
                    }
                  }}
                  className="gov-btn w-full flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {savingSettings ? <Loader2 size={16} className="animate-spin" /> : "ALTERAR PIN"}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ============ MODAL: VEÍCULOS ============ */}
      {veiculosUser && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setVeiculosUser(null)}>
          <div className="bg-card rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-card border-b border-border p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Car className="text-emerald-500" size={20} />
                <div>
                  <h3 className="font-bold text-sm">Veículos (CRLV)</h3>
                  <p className="text-xs text-muted-foreground">{veiculosUser.nome} — {veiculosUser.cpf}</p>
                </div>
              </div>
              <button onClick={() => setVeiculosUser(null)} className="p-2 hover:bg-muted rounded-lg">
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* List */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">
                  Veículos vinculados ({veiculosList.length})
                </h4>
                {veiculosLoading ? (
                  <div className="flex justify-center py-4"><Loader2 className="animate-spin text-primary" /></div>
                ) : veiculosList.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4">Nenhum veículo adicionado.</p>
                ) : (
                  <div className="space-y-2">
                    {veiculosList.map((v: any) => (
                      <div key={v.id} className="bg-muted/30 border border-border rounded-lg p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold truncate">{v.marca_modelo || "(sem modelo)"}</p>
                          <p className="text-xs text-muted-foreground">
                            {v.placa || "—"} • Renavam {v.renavam || "—"} • {v.ano_fabricacao || "—"}/{v.ano_modelo || "—"}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          {v.crlv_url && (
                            <a href={v.crlv_url} target="_blank" rel="noreferrer"
                              className="p-2 bg-blue-500/10 text-blue-500 rounded-lg hover:bg-blue-500/20" title="Abrir CRLV">
                              <ExternalLink size={14} />
                            </a>
                          )}
                          <button onClick={() => handleEditVeiculo(v)}
                            className="p-2 bg-violet-500/10 text-violet-500 rounded-lg hover:bg-violet-500/20" title="Editar">
                            <Pencil size={14} />
                          </button>
                          <button onClick={() => handleDeleteVeiculo(v.id)}
                            className="p-2 bg-destructive/10 text-destructive rounded-lg hover:bg-destructive/20" title="Remover">
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add form */}
              <div className="border-t border-border pt-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-primary">
                    {editingVeiculoId ? "Editar veículo" : "Adicionar veículo"}
                  </h4>
                  {editingVeiculoId && (
                    <button onClick={resetVeiculoForm} className="text-xs text-muted-foreground hover:text-foreground">
                      Cancelar edição
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input placeholder="Marca/Modelo *" value={veiculoForm.marca_modelo}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, marca_modelo: e.target.value.toUpperCase() })}
                    className="col-span-2 bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Placa *" value={veiculoForm.placa}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, placa: e.target.value.toUpperCase() })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Renavam" value={veiculoForm.renavam}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, renavam: e.target.value })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Tipo (ex: MOTOCICLETA)" value={veiculoForm.tipo}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, tipo: e.target.value.toUpperCase() })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Combustível" value={veiculoForm.combustivel}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, combustivel: e.target.value.toUpperCase() })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Ano fabricação" value={veiculoForm.ano_fabricacao}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, ano_fabricacao: e.target.value })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Ano modelo" value={veiculoForm.ano_modelo}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, ano_modelo: e.target.value })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Cor" value={veiculoForm.cor}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, cor: e.target.value.toUpperCase() })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="Último licenciamento" value={veiculoForm.ultimo_licenciamento}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, ultimo_licenciamento: e.target.value })}
                    className="bg-muted rounded-lg px-3 py-2 text-sm" />
                  <input placeholder="CRV segurança" value={veiculoForm.crv_seguranca}
                    onChange={(e) => setVeiculoForm({ ...veiculoForm, crv_seguranca: e.target.value })}
                    className="col-span-2 bg-muted rounded-lg px-3 py-2 text-sm" />
                </div>
                <label className="mt-3 flex items-center gap-2 text-xs bg-muted/40 border border-dashed border-border rounded-lg px-3 py-2 cursor-pointer hover:bg-muted/60">
                  <Upload size={14} className="text-primary" />
                  <span className="flex-1 truncate">{veiculoPdf ? veiculoPdf.name : "Anexar PDF do CRLV (opcional)"}</span>
                  <input type="file" accept="application/pdf" className="hidden"
                    onChange={(e) => setVeiculoPdf(e.target.files?.[0] || null)} />
                </label>
                <button onClick={handleSaveVeiculo} disabled={savingVeiculo}
                  className="mt-3 w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground rounded-lg py-2 text-sm font-semibold hover:opacity-90 disabled:opacity-50">
                  {savingVeiculo ? <Loader2 size={14} className="animate-spin" /> : editingVeiculoId ? <Save size={14} /> : <Plus size={14} />}
                  {editingVeiculoId ? "Salvar alterações" : "Adicionar veículo"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ============ MODAL: EDITAR CNH ============ */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-4 overflow-y-auto" onClick={() => setEditingUser(null)}>
          <div className="bg-card rounded-2xl shadow-2xl max-w-lg w-full my-4" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="sticky top-0 bg-card border-b border-border p-4 flex items-center justify-between rounded-t-2xl">
              <div className="flex items-center gap-2">
                <Pencil className="text-violet-400" size={18} />
                <div>
                  <h3 className="font-bold text-sm">Editar dados da CNH</h3>
                  <p className="text-xs text-muted-foreground">{editingUser.cpf} — {editingUser.nome}</p>
                </div>
              </div>
              <button onClick={() => setEditingUser(null)} className="p-2 hover:bg-muted rounded-lg"><X size={16} /></button>
            </div>

            <div className="p-4 space-y-4">
              {/* Helper */}
              {(() => {
                const field = (label: string, key: string, opts?: { type?: string; select?: string[]; textarea?: boolean }) => (
                  <div key={key} className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{label}</label>
                    {opts?.select ? (
                      <select value={editForm[key] ?? ""} onChange={(e) => setEditForm(f => ({ ...f, [key]: e.target.value }))}
                        className="w-full bg-muted rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-violet-500">
                        <option value="">— selecionar —</option>
                        {opts.select.map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : opts?.textarea ? (
                      <textarea value={editForm[key] ?? ""} onChange={(e) => setEditForm(f => ({ ...f, [key]: e.target.value }))}
                        rows={3}
                        className="w-full bg-muted rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-violet-500 resize-none" />
                    ) : (
                      <input type={opts?.type ?? "text"} value={editForm[key] ?? ""}
                        onChange={(e) => setEditForm(f => ({ ...f, [key]: e.target.value }))}
                        className="w-full bg-muted rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-violet-500" />
                    )}
                  </div>
                );

                return (
                  <div className="space-y-3">
                    {/* CPF (somente leitura) */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">CPF</label>
                      <input disabled value={editingUser.cpf}
                        className="w-full bg-muted/40 rounded-lg px-3 py-2 text-sm text-muted-foreground cursor-not-allowed" />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      {field("Nome completo", "nome")}
                      {field("Sexo", "sexo", { select: ["Masculino", "Feminino"] })}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Categoria", "categoria", { select: ["A", "B", "AB", "C", "D", "E", "ACC", "A/B", "B/C", "C/D", "D/E"] })}
                      {field("UF de Emissão", "uf_emissao")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Data de Validade", "data_validade")}
                      {field("Data de Emissão", "data_emissao")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Registro", "registro")}
                      {field("Data de Nascimento", "data_nascimento")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Local de Emissão", "local_emissao")}
                      {field("Município Expedidor", "municipio_expedidor")}
                    </div>
                    {field("Filiação (mãe)", "filiacao_mae")}
                    {field("Filiação (pai)", "filiacao_pai")}
                    <div className="grid grid-cols-2 gap-3">
                      {field("Nacionalidade", "nacionalidade")}
                      {field("Local de Nascimento", "localidade_nascimento")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Tipo de Documento", "tipo_documento")}
                      {field("Nº do Documento", "numero_documento")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Órgão Expedidor", "orgao_expedidor")}
                      {field("UF Expedidor", "uf_expedidor")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Nº de Registro", "numero_registro")}
                      {field("Nº PGU", "numero_pgu")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("Nº Form. RENACH", "numero_formulario_renach")}
                      {field("Nº Form. CNH", "numero_formulario_cnh")}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {field("1ª Habilitação", "primeira_habilitacao")}
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Permissionário</label>
                        <div className="flex items-center gap-2 bg-muted rounded-lg px-3 py-2">
                          <input type="checkbox" id="perm_check" checked={Boolean(editForm.permissionario)}
                            onChange={(e) => setEditForm(f => ({ ...f, permissionario: e.target.checked }))}
                            className="w-4 h-4 accent-violet-500" />
                          <label htmlFor="perm_check" className="text-sm cursor-pointer">
                            {editForm.permissionario ? "Sim" : "Não"}
                          </label>
                        </div>
                      </div>
                    </div>
                    {field("Quadro de Observações", "quadro_observacoes_cnh", { textarea: true })}
                    <CourseSelector value={editForm.cursos_especializados ?? []}
                      onChange={courses => setEditForm(f => ({ ...f, cursos_especializados: courses }))}
                      disabled={savingEdit} />
                  </div>
                );
              })()}

              {/* Actions */}
              <div className="flex gap-3 pt-2 border-t border-border">
                <button onClick={() => setEditingUser(null)}
                  className="flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold bg-muted text-foreground hover:bg-muted/70">
                  Cancelar
                </button>
                <button onClick={handleSaveEdit} disabled={savingEdit}
                  className="flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50 flex items-center justify-center gap-2">
                  {savingEdit ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  Salvar alterações
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
