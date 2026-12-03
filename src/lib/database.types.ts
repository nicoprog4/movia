export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Table<Row> = {
  Row: Row
  Insert: Partial<Row>
  Update: Partial<Row>
  Relationships: []
}

type AppRole = 'admin' | 'auxiliary' | 'physiotherapist' | 'patient'
type AppointmentStatus = 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'no_show'
type FinanceEntryType = 'income' | 'cost'

export type Database = {
  public: {
    Tables: {
      clinics: Table<{
        id: string
        name: string
        timezone: string
        consent_policy_version: string | null
        public_booking_enabled: boolean
        privacy_policy_url: string | null
        created_at: string
      }>
      profiles: Table<{
        id: string
        full_name: string
        role: AppRole
        phone: string | null
        created_at: string
        updated_at: string
      }>
      clinic_memberships: Table<{
        clinic_id: string
        user_id: string
        role: AppRole
        active: boolean
        created_at: string
      }>
      patients: Table<{
        id: string
        clinic_id: string
        user_id: string | null
        full_name: string
        document_number: string | null
        birth_date: string | null
        phone: string | null
        archived_at: string | null
        created_by: string | null
        created_at: string
        updated_at: string
      }>
      patient_consents: Table<{
        id: string
        clinic_id: string
        patient_id: string
        subject_user_id: string
        policy_version: string
        accepted_at: string
        captured_by: string
      }>
      guest_booking_consents: Table<{
        id: string
        clinic_id: string
        patient_id: string
        appointment_id: string
        policy_version: string
        accepted_at: string
      }>
      patient_therapists: Table<{
        clinic_id: string
        patient_id: string
        therapist_id: string
        assigned_by: string
        assigned_at: string
      }>
      therapist_availability: Table<{
        id: string
        clinic_id: string
        therapist_id: string
        weekday: number
        starts_at: string
        ends_at: string
        effective_from: string
        effective_to: string | null
        created_at: string
      }>
      treatment_plans: Table<{
        id: string
        clinic_id: string
        patient_id: string
        therapist_id: string | null
        title: string
        prescribed_sessions: number
        starts_on: string
        ends_on: string | null
        created_by: string
        created_at: string
      }>
      appointments: Table<{
        id: string
        clinic_id: string
        patient_id: string
        therapist_id: string
        starts_at: string
        ends_at: string
        reason: string | null
        status: AppointmentStatus
        created_by: string | null
        created_at: string
        updated_at: string
      }>
      treatment_sessions: Table<{
        id: string
        clinic_id: string
        plan_id: string
        session_number: number
        status: 'planned' | 'booked' | 'completed' | 'missed' | 'cancelled'
        appointment_id: string | null
        completed_at: string | null
        created_at: string
      }>
      clinical_notes: Table<{
        id: string
        clinic_id: string
        patient_id: string
        appointment_id: string | null
        author_id: string
        reason: string
        observations: string
        recommendations: string | null
        created_at: string
      }>
      reviews: Table<{
        id: string
        clinic_id: string
        patient_id: string
        appointment_id: string
        author_id: string
        rating: number
        comment: string | null
        created_at: string
      }>
      finance_entries: Table<{
        id: string
        clinic_id: string
        entry_type: FinanceEntryType
        amount_cop: number
        category: string
        description: string | null
        occurred_on: string
        created_by: string
        created_at: string
      }>
      audit_events: Table<{
        id: number
        clinic_id: string
        actor_id: string | null
        action: string
        entity: string
        entity_id: string | null
        details: Json
        created_at: string
      }>
    }
    Views: Record<string, never>
    Functions: {
      is_clinic_member: { Args: { p_clinic_id: string }; Returns: boolean }
      has_clinic_role: { Args: { p_clinic_id: string; p_roles: AppRole[] }; Returns: boolean }
      is_patient_owner: { Args: { p_clinic_id: string; p_patient_id: string }; Returns: boolean }
      is_assigned_therapist: { Args: { p_clinic_id: string; p_patient_id: string }; Returns: boolean }
      claim_patient_account: {
        Args: { p_clinic_id: string; p_document_number: string; p_accept_current_policy: boolean }
        Returns: string
      }
      set_clinic_member_role: { Args: { p_clinic_id: string; p_user_id: string; p_role: AppRole }; Returns: undefined }
      book_appointment_for_patient: {
        Args: {
          p_clinic_id: string
          p_patient_id: string
          p_therapist_id: string
          p_starts_at: string
          p_ends_at: string
          p_reason?: string | null
          p_treatment_session_id?: string | null
        }
        Returns: string
      }
      book_appointment: {
        Args: {
          p_clinic_id: string
          p_therapist_id: string
          p_starts_at: string
          p_ends_at: string
          p_reason?: string | null
          p_treatment_session_id?: string | null
        }
        Returns: string
      }
      get_available_slots: {
        Args: { p_clinic_id: string; p_date: string; p_duration_minutes?: number }
        Returns: Array<{ therapist_id: string; therapist_name: string; starts_at: string; ends_at: string }>
      }
      get_clinic_therapists: {
        Args: { p_clinic_id: string }
        Returns: Array<{ therapist_id: string; full_name: string }>
      }
      create_treatment_plan: {
        Args: {
          p_clinic_id: string
          p_patient_id: string
          p_therapist_id: string | null
          p_title: string
          p_prescribed_sessions: number
          p_starts_on?: string
          p_ends_on?: string | null
        }
        Returns: string
      }
      set_appointment_status: {
        Args: { p_appointment_id: string; p_new_status: AppointmentStatus }
        Returns: undefined
      }
      record_clinical_note: {
        Args: {
          p_clinic_id: string
          p_patient_id: string
          p_appointment_id: string | null
          p_reason: string
          p_observations: string
          p_recommendations?: string | null
        }
        Returns: string
      }
      create_review: {
        Args: {
          p_clinic_id: string
          p_patient_id: string
          p_appointment_id: string
          p_rating: number
          p_comment?: string | null
        }
        Returns: string
      }
      record_patient_consent: { Args: { p_clinic_id: string }; Returns: string }
      get_public_booking_info: {
        Args: { p_clinic_id: string }
        Returns: Array<{
          clinic_name: string
          timezone: string
          privacy_policy_url: string | null
          booking_ready: boolean
        }>
      }
      get_public_available_slots: {
        Args: { p_clinic_id: string; p_date: string; p_duration_minutes?: number }
        Returns: Array<{ therapist_id: string; therapist_name: string; starts_at: string; ends_at: string }>
      }
      book_guest_appointment: {
        Args: {
          p_clinic_id: string
          p_full_name: string
          p_document_number: string
          p_phone: string
          p_therapist_id: string
          p_starts_at: string
          p_ends_at: string
          p_accept_privacy: boolean
          p_reason?: string | null
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role: AppRole
      appointment_status: AppointmentStatus
      finance_entry_type: FinanceEntryType
    }
    CompositeTypes: Record<string, never>
  }
}
