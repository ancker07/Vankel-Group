
export type Role = 'SUPERADMIN' | 'ADMIN' | 'PROFESSIONAL' | 'SYNDIC' | 'CLIENT' | 'CONTACT_FORM';
export type Language = 'EN' | 'FR' | 'NL';
export type Urgency = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';


export interface AdminUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  createdAt: string;
}

export interface SignupRequest {
  id: string;
  role: 'ADMIN' | 'SYNDIC';
  firstName: string;
  lastName: string;
  email: string;
  password?: string;
  phone: string;
  companyName?: string; // For Syndics
  timestamp: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

// ON_HOLD removed
// PENDING_VALIDATION: a technician finished and sent it to the admin; it waits in the admin's review queue until the
// admin approves it, which makes it COMPLETED ("Done").
export type InterventionStatus = 'PENDING' | 'DELAYED' | 'PENDING_VALIDATION' | 'COMPLETED';

export type Sector =
  | 'ELECTRICITE'
  | 'CARRELAGE'
  | 'SANITAIRE'
  | 'CHAUFFAGE'
  | 'PLOMBERIE'
  | 'PEINTURE'
  | 'MENUISERIE'
  | 'GENERAL'
  | 'AUTRE';

export interface Tenant {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
}

export interface Building {
  id: string;
  address: string;
  city: string;
  tenants: Tenant[];
  phone: string;
  linkedProfessionalId: string;
  linkedSyndicId: string;
  adminNote: string;
  imageUrl?: string;
  installationDate: string; // ISO date for predictive
  devices: Device[];
}

export interface Device {
  id: string;
  name: string;
  type: string;
  installationDate: string;
  lastMaintenance?: string;
}

export interface Professional {
  id: string;
  companyName: string;
  contactPerson: string;
  phone: string;
  landline: string;
  email: string;
  address: string;
}

export interface Syndic {
  id: string;
  companyName: string;
  contactPerson: string;
  phone: string; // Used for WhatsApp
  landline: string;
  email: string;
  address: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role?: string;
  company_name?: string;
}

export interface Intervention {
  id: string;
  buildingId: string;
  title: string; // Mandatory title
  title_en?: string;
  title_fr?: string;
  title_nl?: string;
  category: string; // Legacy category field, kept for compatibility but UI should favor sector
  sector: Sector; // New mandatory sector field
  description: string; // Mandatory technical description
  description_en?: string;
  description_fr?: string;
  description_nl?: string;
  scheduledDate: string;
  createdAt?: string; // New field for tracking creation time
  updatedAt?: string; // last save (the report's date)
  status: InterventionStatus;
  notes: Note[];
  photos: string[]; // Photos are stored separately and NOT included in PDF reports
  documents: Document[]; // Documents are stored separately and NOT included in PDF reports
  proId: string;
  /** The work is assigned to an admin / super admin (shown as a blue badge) */
  assignedToAdmin?: boolean;
  professional?: User;
  signature?: string;
  completedAt?: string;
  adminFeedback?: string;
  // Set while a technician's work waits for an admin's review (cleared when an admin saves it)
  submittedAt?: string;
  submittedByName?: string;
  /** The customer's reference from the original mission e-mail (AO-3008, INT-36524...): the report's title */
  reference?: string;
  /** When / by whom the admin approved the technician's work */
  approvedAt?: string;
  approvedByName?: string;

  // Delay Management (New)
  delayedRescheduleDate?: string; // Optional rescheduling
  delayReason?: string; // Enum Key
  delayDetails?: string; // Free text
  delayedAt?: string; // Timestamp

  // Sector Metadata
  sectorSource?: 'MANUAL' | 'SYSTEM';
  sectorConfidence?: 'HIGH' | 'MEDIUM' | 'LOW';

  // Contact Sur Place (Specific to this intervention)
  onSiteContactName?: string;
  onSiteContactPhone?: string;
  onSiteContactEmail?: string;

  // Source Tracking for Email Automation
  sourceType?: 'MANUAL' | 'EMAIL' | 'MAINTENANCE_PLAN' | 'CONTACT_FORM'; // Added MAINTENANCE_PLAN and CONTACT_FORM
  sourceMessageId?: string;
  sourceDetails?: {
    from: string;
    subject: string;
    receivedAt: string;
  };

  // Link to Maintenance Plan
  maintenancePlanId?: string;
  isMaintenanceOccurrence?: boolean;

  // Intervention Number (e.g. OS-123)
  interventionNumber?: string;
  urgency?: Urgency;
  syndicId?: string;
  extractedSyndicName?: string;
}


export interface Note {
  id: string;
  author: string;
  authorRole: Role;
  content: string;
  timestamp: string;
  isInternal: boolean;
}

export interface Document {
  id: string;
  name: string;
  type: 'OFFER' | 'INVOICE' | 'REPORT' | 'OTHER' | 'EMAIL_ATTACHMENT';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  url: string;
  timestamp: string;
  /** The file's MIME type as the server stored it (image/jpeg, application/pdf...) */
  mime?: string;
  /** The text shown directly under this photo in the PDF report */
  caption?: string;
}

export interface Mission {
  id: string;
  buildingId: string;
  requestedBy: Role;
  title?: string; // Optional title for missions
  title_en?: string;
  title_fr?: string;
  title_nl?: string;
  proId?: string;
  assignedUserId?: string;
  assignedUser?: User;
  /** The work is assigned to an admin / super admin (shown as a blue badge) */
  assignedToAdmin?: boolean;
  syndicId?: string;
  category: string;
  sector: Sector; // Mandatory
  description: string;
  description_en?: string;
  description_fr?: string;
  description_nl?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  timestamp: string;

  // Sector Metadata
  sectorSource?: 'MANUAL' | 'SYSTEM';
  sectorConfidence?: 'HIGH' | 'MEDIUM' | 'LOW';

  // Contact Sur Place (Specific to this mission)
  onSiteContactName?: string;
  onSiteContactPhone?: string;
  onSiteContactEmail?: string;

  // Source Tracking
  sourceType?: 'MANUAL' | 'EMAIL' | 'CONTACT_FORM';
  sourceMessageId?: string;
  sourceDetails?: {
    from: string;
    subject: string;
    receivedAt: string;
  };

  // Intervention Number (e.g. OS-123)
  interventionNumber?: string;
  urgency?: Urgency;
  extractedSyndicName?: string;
  documents: Document[];
}


export type MaintenanceFrequency = 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export interface MaintenancePlan {
  id: string;
  buildingId: string;
  title: string;
  title_en?: string;
  title_fr?: string;
  title_nl?: string;
  description?: string;
  description_en?: string;
  description_fr?: string;
  description_nl?: string;
  recurrence: {
    frequency: MaintenanceFrequency;
    interval: number; // e.g., 1
    startDate: string; // ISO
    endDate: string; // ISO (startDate + 5 years)
  };
  createdAt: string;
  status: 'ACTIVE' | 'CANCELLED';
  syndicId?: string; // Cache for easier display
}

export interface MaintenanceRule {
  id: string;
  buildingId: string;
  deviceId?: string;
  label: string;
  cycleDays: number;
  lastRun?: string;
}

export interface AppNotification {
  id: string;
  targetIds: string[]; // List of IDs (Admin, specific Pro ID, specific Syndic ID)
  buildingId: string;
  buildingAddress: string;
  interventionId?: string;
  title: string;
  title_en?: string;
  title_fr?: string;
  title_nl?: string;
  body?: string;
  body_en?: string;
  body_fr?: string;
  body_nl?: string;
  // local ones use the first values; notifications from the server carry their own type (intervention, account, ...)
  type: 'CREATED' | 'UPDATED' | 'STATUS_CHANGE' | 'MISSION_DECISION' | 'MAINTENANCE_AUTO' | 'EMAIL_INGESTION' | 'EMAIL_INGESTION_ERROR' | (string & {});
  timestamp: string;
  read: boolean;
  /** Set when the notification comes from the server (id used to mark it read there). */
  serverId?: number;
}

// --- EMAIL AUTOMATION TYPES ---

export interface IncomingEmail {
  messageId: string;
  from: string;
  subject: string;
  body: string;
  receivedAt: string;
  attachments?: {
    filename: string;
    mimeType: string;
    content?: string; // Simulated text content for PDF parsing
    url: string;
  }[];
}

export interface ExtractionField<T> {
  value: T;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  source: 'EMAIL_BODY' | 'PDF_ATTACHMENT' | 'SIGNATURE' | 'UNKNOWN';
  evidence?: string;
}

export interface EmailIngestionLog {
  id: string;
  messageId: string;
  receivedAt: string;
  from: string;
  subject: string;
  status: 'PROCESSED' | 'IGNORED' | 'ERROR' | 'NEEDS_REVIEW';
  reason?: string;
  createdMissionId?: string; // Changed from createdInterventionId
  extractedJson?: {
    address?: string | { raw?: string; street?: string; number?: string; city?: string;[key: string]: any };
    title?: string;
    sector?: Sector;
    description?: string;
    requestedDate?: string;
    reference?: string;
    contactOnSite?: {
      name?: string | ExtractionField<string>;
      phone?: string | ExtractionField<string>;
      email?: string | ExtractionField<string>;
      alternatives?: any[];
    };
    syndic?: string;
  };
  createdAt: string;
}

export interface EmailAttachment {
  id: number;
  email_id: number;
  file_name: string;
  file_path: string;
  mime_type: string | null;
  file_size: number | null;
  created_at: string;
}

export interface Email {
  id: number;
  message_id: string;
  thread_id: string | null;
  in_reply_to: string | null;
  subject: string | null;
  from_address: string;
  from_name: string | null;
  to_address: string | null;
  body_text: string | null;
  body_html: string | null;
  received_at: string;
  ingested_at: string | null;
  ingestion_status?: 'PENDING' | 'PROCESSED' | 'IGNORED' | 'ERROR' | 'NEEDS_REVIEW';
  ingestion_reason?: string;
  extracted_data?: any;
  is_read: boolean;
  created_at: string;
  updated_at: string;
  attachments?: EmailAttachment[];
  thread?: Email[];
  thread_count?: number;
}