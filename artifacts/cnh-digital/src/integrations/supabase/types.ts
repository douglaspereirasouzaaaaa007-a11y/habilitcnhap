export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      admin_users: {
        Row: {
          created_at: string | null
          has_pin: boolean
          id: string
          password_hash: string
          pin_hash: string | null
          username: string
        }
        Insert: {
          created_at?: string | null
          has_pin?: boolean
          id?: string
          password_hash: string
          pin_hash?: string | null
          username: string
        }
        Update: {
          created_at?: string | null
          has_pin?: boolean
          id?: string
          password_hash?: string
          pin_hash?: string | null
          username?: string
        }
        Relationships: []
      }
      cnh_crop_template: {
        Row: {
          back_h: number
          back_w: number
          back_x: number
          back_y: number
          created_at: string
          detail_h: number
          detail_w: number
          detail_x: number
          detail_y: number
          front_h: number
          front_w: number
          front_x: number
          front_y: number
          id: string
          is_active: boolean
          name: string
          qr_h: number
          qr_w: number
          qr_x: number
          qr_y: number
          updated_at: string
        }
        Insert: {
          back_h?: number
          back_w?: number
          back_x?: number
          back_y?: number
          created_at?: string
          detail_h?: number
          detail_w?: number
          detail_x?: number
          detail_y?: number
          front_h?: number
          front_w?: number
          front_x?: number
          front_y?: number
          id?: string
          is_active?: boolean
          name?: string
          qr_h?: number
          qr_w?: number
          qr_x?: number
          qr_y?: number
          updated_at?: string
        }
        Update: {
          back_h?: number
          back_w?: number
          back_x?: number
          back_y?: number
          created_at?: string
          detail_h?: number
          detail_w?: number
          detail_x?: number
          detail_y?: number
          front_h?: number
          front_w?: number
          front_x?: number
          front_y?: number
          id?: string
          is_active?: boolean
          name?: string
          qr_h?: number
          qr_w?: number
          qr_x?: number
          qr_y?: number
          updated_at?: string
        }
        Relationships: []
      }
      cnh_users: {
        Row: {
          bloqueios_ativos: Json
          categoria: string | null
          cpf: string | null
          created_at: string | null
          data_emissao: string | null
          data_nascimento: string | null
          data_validade: string | null
          expires_at: string | null
          filiacao_mae: string | null
          filiacao_pai: string | null
          foto_condutor: string | null
          habilitacao_estrangeira: Json
          historico_emissoes: Json
          id: string
          image_back: string | null
          image_detail: string | null
          image_front: string | null
          image_qrcode: string | null
          is_active: boolean
          local_emissao: string | null
          localidade_nascimento: string | null
          municipio_expedidor: string | null
          nacionalidade: string | null
          nome: string
          numero_documento: string | null
          numero_formulario_cnh: string | null
          numero_formulario_renach: string | null
          numero_pgu: string | null
          numero_registro: string | null
          orgao_expedidor: string | null
          password_hash: string
          permissionario: string | null
          pid: Json
          plain_password: string | null
          primeira_habilitacao: string | null
          qr_code_url: string | null
          quadro_observacoes_cnh: string | null
          registro: string | null
          sexo: string | null
          status: string
          tipo_documento: string | null
          uf_dominio: string | null
          uf_emissao: string | null
          uf_expedidor: string | null
          uf_habilitacao_atual: string | null
          updated_at: string | null
          username: string
          veiculos: Json
          webhook_url: string | null
        }
        Insert: {
          bloqueios_ativos?: Json
          categoria?: string | null
          cpf?: string | null
          created_at?: string | null
          data_emissao?: string | null
          data_nascimento?: string | null
          data_validade?: string | null
          expires_at?: string | null
          filiacao_mae?: string | null
          filiacao_pai?: string | null
          foto_condutor?: string | null
          habilitacao_estrangeira?: Json
          historico_emissoes?: Json
          id?: string
          image_back?: string | null
          image_detail?: string | null
          image_front?: string | null
          image_qrcode?: string | null
          is_active?: boolean
          local_emissao?: string | null
          localidade_nascimento?: string | null
          municipio_expedidor?: string | null
          nacionalidade?: string | null
          nome: string
          numero_documento?: string | null
          numero_formulario_cnh?: string | null
          numero_formulario_renach?: string | null
          numero_pgu?: string | null
          numero_registro?: string | null
          orgao_expedidor?: string | null
          password_hash: string
          permissionario?: string | null
          pid?: Json
          plain_password?: string | null
          primeira_habilitacao?: string | null
          qr_code_url?: string | null
          quadro_observacoes_cnh?: string | null
          registro?: string | null
          sexo?: string | null
          status?: string
          tipo_documento?: string | null
          uf_dominio?: string | null
          uf_emissao?: string | null
          uf_expedidor?: string | null
          uf_habilitacao_atual?: string | null
          updated_at?: string | null
          username: string
          veiculos?: Json
          webhook_url?: string | null
        }
        Update: {
          bloqueios_ativos?: Json
          categoria?: string | null
          cpf?: string | null
          created_at?: string | null
          data_emissao?: string | null
          data_nascimento?: string | null
          data_validade?: string | null
          expires_at?: string | null
          filiacao_mae?: string | null
          filiacao_pai?: string | null
          foto_condutor?: string | null
          habilitacao_estrangeira?: Json
          historico_emissoes?: Json
          id?: string
          image_back?: string | null
          image_detail?: string | null
          image_front?: string | null
          image_qrcode?: string | null
          is_active?: boolean
          local_emissao?: string | null
          localidade_nascimento?: string | null
          municipio_expedidor?: string | null
          nacionalidade?: string | null
          nome?: string
          numero_documento?: string | null
          numero_formulario_cnh?: string | null
          numero_formulario_renach?: string | null
          numero_pgu?: string | null
          numero_registro?: string | null
          orgao_expedidor?: string | null
          password_hash?: string
          permissionario?: string | null
          pid?: Json
          plain_password?: string | null
          primeira_habilitacao?: string | null
          qr_code_url?: string | null
          quadro_observacoes_cnh?: string | null
          registro?: string | null
          sexo?: string | null
          status?: string
          tipo_documento?: string | null
          uf_dominio?: string | null
          uf_emissao?: string | null
          uf_expedidor?: string | null
          uf_habilitacao_atual?: string | null
          updated_at?: string | null
          username?: string
          veiculos?: Json
          webhook_url?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      check_admin_has_pin: { Args: { p_username: string }; Returns: boolean }
      create_cnh_user_with_password: {
        Args: {
          p_categoria?: string
          p_cpf: string
          p_data_emissao?: string
          p_data_nascimento?: string
          p_data_validade?: string
          p_filiacao_mae?: string
          p_filiacao_pai?: string
          p_local_emissao?: string
          p_nacionalidade?: string
          p_nome: string
          p_password: string
          p_registro?: string
          p_sexo?: string
          p_uf_emissao?: string
        }
        Returns: string
      }
      set_admin_pin: {
        Args: { p_password: string; p_pin: string; p_username: string }
        Returns: boolean
      }
      update_admin_password: {
        Args: {
          p_new_password: string
          p_old_password: string
          p_username: string
        }
        Returns: boolean
      }
      update_cnh_user_password: {
        Args: { p_new_password: string; p_user_id: string }
        Returns: undefined
      }
      verify_admin_login: {
        Args: { p_password: string; p_username: string }
        Returns: {
          admin_id: string
          admin_username: string
        }[]
      }
      verify_admin_pin: {
        Args: { p_pin: string; p_username: string }
        Returns: {
          admin_id: string
          admin_username: string
        }[]
      }
      verify_user_login: {
        Args: { p_cpf: string; p_password: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
