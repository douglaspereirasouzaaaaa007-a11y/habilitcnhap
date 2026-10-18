import { useEffect, useRef, useState } from "react";
import { Camera, User as UserIcon, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import ChangePasswordForm from "@/components/ChangePasswordForm";
import { readStoredCnhUser } from "@/lib/cnhUserPersistence";

interface UserData { id?: string; nome: string; cpf: string }

const PerfilPage = () => {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [user, setUser] = useState<UserData | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);

  useEffect(() => {
    const stored = readStoredCnhUser();
    if (!stored) { navigate("/"); return; }
    setUser(stored as unknown as UserData);
    setAvatar(localStorage.getItem("cnh_avatar"));
  }, [navigate]);

  const handlePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const data = reader.result as string;
      localStorage.setItem("cnh_avatar", data);
      setAvatar(data);
    };
    reader.readAsDataURL(f);
  };

  if (!user) return null;
  const initial = (user.nome?.[0] || "U").toUpperCase();

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="PERFIL" />

      <main className="flex-1 px-5 pt-6 pb-8">
        <div className="flex flex-col items-center">
          <div className="relative">
            <div
              className="w-[150px] h-[150px] rounded-full border-[5px] border-[#1565C0] overflow-hidden flex items-center justify-center bg-[#E0E0E0]"
            >
              {avatar ? (
                <img src={avatar} alt="Foto" className="w-full h-full object-cover" />
              ) : (
                <span className="text-[64px] font-black text-[#1565C0]">{initial}</span>
              )}
            </div>
            <button
              onClick={() => fileRef.current?.click()}
              className="absolute bottom-1 right-1 w-12 h-12 rounded-full bg-[#1565C0] border-4 border-white flex items-center justify-center active:scale-90 transition-transform"
              aria-label="Trocar foto"
            >
              <Camera size={20} color="#fff" />
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePick} />
          </div>

          <h2 className="text-[22px] font-black text-center mt-5 uppercase text-[#1a1a1a] leading-tight">
            {user.nome}
          </h2>
          <p className="text-[18px] text-[#7a7a7a] mt-2">{user.cpf}</p>
        </div>

        <ChangePasswordForm userId={user.id} />

        <div className="border-t border-black/10 my-6" />

        <h3 className="text-[17px] font-extrabold text-[#1a1a1a] mb-3">Acessos disponíveis</h3>

        <button
          onClick={() => navigate("/home")}
          className="w-full bg-white rounded-2xl p-4 flex items-center gap-4 mb-3 shadow-sm active:scale-[0.98] transition-transform"
        >
          <span className="w-12 h-12 rounded-xl bg-[#E3EEFB] flex items-center justify-center">
            <UserIcon size={22} className="text-[#1565C0]" strokeWidth={2.2} />
          </span>
          <div className="flex-1 text-left">
            <p className="font-extrabold text-[17px] text-[#1a1a1a]">Cidadão</p>
            <p className="text-[14px] text-[#6b6b6b] leading-tight">Acesso aos serviços para sua CNH, veículos e infrações</p>
          </div>
          <span className="text-[#1565C0] text-2xl">›</span>
        </button>

        <button
          onClick={() => navigate("/instrutor")}
          className="w-full bg-white rounded-2xl p-4 flex items-center gap-4 shadow-sm active:scale-[0.98] transition-transform"
        >
          <span className="w-12 h-12 rounded-xl bg-[#E3EEFB] flex items-center justify-center">
            <Users size={22} className="text-[#1565C0]" strokeWidth={2.2} />
          </span>
          <div className="flex-1 text-left">
            <p className="font-extrabold text-[17px] text-[#1a1a1a]">Instrutor de trânsito</p>
            <p className="text-[14px] text-[#6b6b6b] leading-tight">Acesso à área destinada aos instrutores</p>
          </div>
          <span className="text-[#1565C0] text-2xl">›</span>
        </button>
      </main>
    </div>
  );
};

export default PerfilPage;
