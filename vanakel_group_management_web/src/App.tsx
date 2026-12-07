import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import HomePage from '@/features/home/pages/HomePage';
import Header from '@/components/layout/Header';
import Sidebar from '@/components/layout/Sidebar/Sidebar';
import MobileSidebar from '@/components/layout/Sidebar/MobileSidebar';
import BottomNav from '@/components/layout/BottomNav';
import SyndicDashboard from '@/features/dashboard/pages/SyndicDashboard';
import AdminDashboard from '@/features/dashboard/pages/AdminDashboard';
import SyndicNotificationsPage from '@/features/dashboard/pages/SyndicNotificationsPage';


import GestionPage from '@/features/management/pages/ManagementPage';
import OngoingInterventions from '@/features/dashboard/components/OngoingInterventions';
import MissionsPage from '@/features/missions/pages/MissionsPage';
import MaintenancePage from '@/features/maintenance/pages/MaintenancePage';
import ReportsPage from '@/features/reports/pages/ReportsPage';
import EmailIngestionPage from '@/features/dashboard/pages/EmailIngestionPage';
import EmailsPage from '@/features/dashboard/pages/EmailsPage';
import EmailDetailPage from '@/features/dashboard/pages/EmailDetailPage';
import SuperAdminDashboard from '@/features/dashboard/pages/SuperAdminDashboard';
import SuperAdminLogin from '@/features/auth/pages/SuperAdminLogin';
import LoginPage from '@/features/auth/pages/LoginPage';
import ProfilePage from '@/features/auth/pages/ProfilePage';
import AiSettingsPage from '@/features/dashboard/pages/AiSettingsPage';
import ContactsPage from '@/features/dashboard/pages/ContactsPage';
import PushNotificationsPage from '@/features/dashboard/pages/PushNotificationsPage';
import TeamPage from '@/features/team/pages/TeamPage';
import AccessPage from '@/features/access/pages/AccessPage';
import CompletedMissionsPage from '@/features/interventions/pages/CompletedMissionsPage';
import { setAuthUser, clearAuthUser, usePermissions, getAuthUserId } from '@/lib/permissions';

import BuildingProfile from '@/features/buildings/pages/BuildingProfile';
import InterventionSlip from '@/features/interventions/components/InterventionSlip';
import CreateInterventionModal from '@/features/interventions/components/CreateInterventionModal';
import CreateMaintenanceModal from '@/features/maintenance/components/CreateMaintenanceModal';
import EditMaintenanceModal from '@/features/maintenance/components/EditMaintenanceModal';
import PendingApprovalPage from '@/features/auth/pages/PendingApprovalPage';

import DashboardListModal from '@/features/dashboard/components/DashboardListModal';
import MissionActionModal from '@/features/missions/components/MissionActionModal';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import ToastContainer from '@/components/common/ToastContainer';
import OnboardingTour from '@/features/dashboard/components/OnboardingTour';
import { dataService } from '@/services/dataService';
import { authService } from '@/features/auth/services/authService';
import { STORAGE_BASE_URL, setApiLanguage } from '@/lib/apiClient';
import { mapApiIntervention, keepUnchanged, reviewQueue } from '@/lib/interventionSync';

import {
  mockSyndics,
  mockProfessionals
} from '@/utils/mockData';
import {
  Role,
  Language,
  Building,
  Intervention,
  Mission,
  Syndic,
  Professional,
  AppNotification,
  EmailIngestionLog,
  MaintenancePlan,
  MaintenanceFrequency,
  SignupRequest,
  AdminUser,
  Urgency,
  InterventionStatus,
  Sector,
  IncomingEmail,
  Email
} from '@/types';


import { TRANSLATIONS } from '@/utils/constants';
import { runEmailIngestion } from '@/features/dashboard/services/emailIngestion';

const LANGUAGE_STORAGE_KEY = 'vanakel_language';
const isLanguage = (value: string | null): value is Language => value === 'EN' || value === 'FR' || value === 'NL';

const App: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Global State
  const [role, setRole] = useState<Role | null>(() => {
    const savedRole = localStorage.getItem('vanakel_role');
    if (savedRole) return savedRole as Role;
    return null;
  });
  const [lang, setLangState] = useState<Language>(() => {
    const savedLanguage = sessionStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguage(savedLanguage) ? savedLanguage : 'FR';
  });
  useEffect(() => { setApiLanguage(lang); }, [lang]);

  // Picking a language also tells the server (when logged in), so notifications and e-mails follow it
  const setLang = (next: Language) => {
    if (next === lang) return;
    sessionStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    setLangState(next);
    if (localStorage.getItem('vanakel_authToken')) {
      dataService.updateLocale(next).catch(() => { /* offline / not allowed: the UI language still changes */ });
    }
  };
  const [userName, setUserName] = useState<string>(() => localStorage.getItem('vanakel_userName') || 'Vanakel User');
  const [isApproved, setIsApproved] = useState<boolean>(() => {
    const saved = localStorage.getItem('vanakel_isApproved');
    return saved === 'true';
  });
  const [fullUserData, setFullUserData] = useState<any>(null);
  const can = usePermissions();
  const isTechnician = role === 'PROFESSIONAL';

  // Refresh the user's role permissions from the API (they can change at any time)
  useEffect(() => {
    if (!role || !localStorage.getItem('vanakel_authToken')) return;
    dataService.getMe()
      .then(res => {
        if (!res?.user) return;
        const changed = JSON.stringify(res.user.permissions) !== localStorage.getItem('vanakel_permissions');
        setAuthUser(res.user);
        setMe({ id: String(res.user.id), name: res.user.name, email: res.user.email, role: res.user.role });
        if (res.user.role === 'PROFESSIONAL' && role !== 'PROFESSIONAL') {
          setRole('PROFESSIONAL');
          localStorage.setItem('vanakel_role', 'PROFESSIONAL');
        }
        // Permissions were missing or changed: reload the data they control
        if (changed) refreshGlobalData(true);
      })
      .catch(() => { /* 401 handled on next action; keep cached permissions */ });
  }, [role]);

  useEffect(() => {
    const fetchProfile = async () => {
      const email = localStorage.getItem('vanakel_userEmail');
      if (role) {
        try {
          const response = await authService.getProfile(email);
          if (response.success) {
            setFullUserData(response.user);
          }
        } catch (error) {
          console.error("Error fetching profile:", error);
        }
      }
    };

    fetchProfile();
  }, [role]);


  // Data State
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [maintenancePlans, setMaintenancePlans] = useState<MaintenancePlan[]>([]);
  const [syndics, setSyndics] = useState<Syndic[]>([]);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [signupRequests, setSignupRequests] = useState<SignupRequest[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  // The logged-in user (matched by login email) and whether a given assignee is an admin / super admin
  // The logged-in account (from login and /me); the users list does not include yourself
  const [me, setMe] = useState<{ id: string; name: string; email?: string; role: string } | null>(null);
  const currentUserId = me?.id || getAuthUserId();
  const isAdminAssignee = (proId?: string | null) => !!proId && (
    allUsers.some(u => String(u.id) === String(proId) && (u.role === 'ADMIN' || u.role === 'SUPERADMIN')) ||
    (String(proId) === currentUserId && (localStorage.getItem('vanakel_role') === 'ADMIN' || localStorage.getItem('vanakel_role') === 'SUPERADMIN'))
  );
  const [superAdminStats, setSuperAdminStats] = useState<any>(null);

  // Feature State
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailIngestionLog[]>([]);
  const [processedEmailIds, setProcessedEmailIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('vanakel_processed_emails') || '[]');
    } catch { return []; }
  });

  const [showNotifications, setShowNotifications] = useState(false);
  const [toastMessages, setToastMessages] = useState<{ id: string, title: string, message: string }[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [isIngesting, setIsIngesting] = useState(false);
  const lastErrorRef = useRef<{ hash: string, time: number } | null>(null);

  // Selection & Selection Modals
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [selectedInterventionId, setSelectedInterventionId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreateMaintenanceModal, setShowCreateMaintenanceModal] = useState(false);
  const [editMaintenancePlan, setEditMaintenancePlan] = useState<MaintenancePlan | null>(null);
  const [preSelectedBuildingForMaintenance, setPreSelectedBuildingForMaintenance] = useState<string | undefined>(undefined);
  const [deletePlanId, setDeletePlanId] = useState<string | null>(null);
  const [profileInitialTab, setProfileInitialTab] = useState<'data' | 'history' | 'notes' | 'plan' | 'docs' | 'entretien'>('data');
  const [missionActionModal, setMissionActionModal] = useState<{ type: 'APPROVE' | 'REJECT'; mission: Mission } | null>(null);
  const [missionDate, setMissionDate] = useState('');
  const [missionAssignee, setMissionAssignee] = useState('');
  const [listModal, setListModal] = useState<{ isOpen: boolean; title: string; items: (Intervention | Mission)[] }>({ isOpen: false, title: '', items: [] });
  const [isTourActive, setIsTourActive] = useState(false);
  const [showCompare, setShowCompare] = useState(false);

  // Only the newest refresh may write: an older answer that lands late (slow tablet / phone network) still has
  // the data from before a save, and would put a completed or delayed intervention back into "Ongoing".
  const refreshSeq = useRef(0);

  const refreshGlobalData = async (silent = false) => {
    const mySeq = ++refreshSeq.current;
    const isNewest = () => mySeq === refreshSeq.current;
    if (!silent) setIsRefreshing(true);
    try {
      // Only load what the role may see; one refused request must not blank the whole app
      // ...but do remember which ones failed so the user can see it (and retry)
      const failed: string[] = [];
      const failedLabels = new Set<string>();
      const load = <T,>(allowed: boolean, request: () => Promise<T>, label = 'data') =>
        allowed
          ? request().catch((err: any) => {
              console.error(`Failed to load ${label}:`, err);
              const status = err?.response?.status;
              failed.push(status ? `${label} (${status})` : `${label} (no response)`);
              failedLabels.add(label);
              return [] as unknown as T;
            })
          : Promise.resolve([] as unknown as T);
      const [apiBuildings, apiMissions, apiInterventions, apiSyndics, apiPendingUsers, apiMaintenancePlans] = await Promise.all([
        load(can('buildings.view'), dataService.getBuildings, 'buildings'),
        load(can('missions.view'), dataService.getMissions, 'missions'),
        load(can('interventions.view'), dataService.getInterventions, 'interventions'),
        load(can('buildings.view'), dataService.getSyndics, 'syndics'),
        load(can('users.view'), dataService.getPendingUsers, 'pending users'),
        load(!isTechnician && can('maintenance.view'), dataService.getMaintenancePlans, 'maintenance plans')
      ]);
      if (!isNewest()) return; // a newer refresh (e.g. the one started by a save) is on its way: it has the right data
      setLoadErrors(failed);

      if (apiBuildings) {
        const mappedBuildings: Building[] = apiBuildings.map((b: any) => {
          let img = b.image_url;
          if (img) {
            if (img.includes('localhost')) {
              img = img.replace(/http:\/\/localhost(:\d+)?\/storage\//, '');
            }
            if (!img.startsWith('http')) {
              img = `${STORAGE_BASE_URL}/${img}`;
            }
          }
          return {
            id: String(b.id),
            address: b.address,
            city: b.city,
            imageUrl: img || 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?q=80&w=1000&auto=format&fit=crop',
            tenants: (b.tenants || []).map((t: any) => ({
              firstName: t.first_name,
              lastName: t.last_name,
              email: t.email,
              phone: t.phone
            })),
            phone: b.phone || '',
            linkedProfessionalId: b.pro_id ? String(b.pro_id) : undefined,
            linkedSyndicId: b.syndic_id ? String(b.syndic_id) : undefined,
            adminNote: b.admin_note || '',
            installationDate: b.created_at,
            devices: b.devices || []
          };
        });
        setBuildings(mappedBuildings);
      }

      if (apiMissions) {
        const mappedMissions: Mission[] = apiMissions.map((m: any) => ({
          id: String(m.id),
          buildingId: String(m.building_id),
          extractedAddress: m.extracted_address,
          requestedBy: m.requested_by,
          title: m.title,
          title_en: m.title_en,
          title_fr: m.title_fr,
          title_nl: m.title_nl,
          category: m.category,
          sector: m.sector as Sector,
          description: m.description,
          description_en: m.description_en,
          description_fr: m.description_fr,
          description_nl: m.description_nl,
          status: m.status,
          timestamp: m.created_at,
          urgency: m.urgency as Urgency,
          onSiteContactName: m.on_site_contact_name,
          onSiteContactPhone: m.on_site_contact_phone,
          onSiteContactEmail: m.on_site_contact_email,
          assignedUserId: m.assigned_user_id ? String(m.assigned_user_id) : undefined,
          assignedToAdmin: !!m.assigned_to_admin,
          assignedUser: m.assigned_user ? {
            id: String(m.assigned_user.id),
            name: m.assigned_user.name,
            email: m.assigned_user.email,
            phone: m.assigned_user.phone,
            role: m.assigned_user.role
          } : undefined,
          syndicId: String(m.syndic_id || ''),
          sourceType: m.source_type,
          sourceMessageId: m.source_message_id,
          sourceDetails: m.source_details,
          documents: (m.documents || []).map((d: any) => {
            let path = d.file_path;
            if (path && path.includes('localhost')) {
              path = path.replace(/http:\/\/localhost(:\d+)?\/storage\//, '').replace(/http:\/\/localhost(:\d+)?\//, '');
            }
            return {
              id: String(d.id),
              name: d.file_name,
              type: 'OTHER',
              status: 'APPROVED',
              url: path.startsWith('http') ? path : `${STORAGE_BASE_URL}/${path}`,
              timestamp: d.created_at
            };
          })
        }));
        setMissions(mappedMissions);
      }

      // a failed request keeps what is on screen (never blank the list because the network hiccuped)
      if (apiInterventions && !failedLabels.has('interventions')) {
        const mappedInterventions: Intervention[] = apiInterventions.map(mapApiIntervention);
        // objects that did not change are kept, so an open slip does not lose photos it has not saved yet
        setInterventions(prev => keepUnchanged(prev, mappedInterventions));
      }

      if (apiSyndics) {
        const mappedSyndics: Syndic[] = apiSyndics.map((s: any) => ({
          id: String(s.id),
          companyName: s.company_name,
          contactPerson: s.contact_person,
          phone: s.phone,
          email: s.email,
          landline: s.landline || '',
          address: s.address || ''
        }));
        setSyndics(mappedSyndics);
      }

      if (apiPendingUsers) {
        const mappedUsers: SignupRequest[] = apiPendingUsers.map((u: any) => ({
          id: String(u.id),
          role: u.role,
          firstName: u.name.split(' ')[0] || '',
          lastName: u.name.split(' ').slice(1).join(' ') || '',
          email: u.email,
          phone: u.phone || '',
          companyName: u.company_name || '',
          timestamp: u.created_at,
          status: u.status
        }));
        setSignupRequests(mappedUsers);
      }

      if (apiMaintenancePlans) {
        const mappedPlans: MaintenancePlan[] = apiMaintenancePlans.map((p: any) => ({
          id: String(p.id),
          buildingId: String(p.building_id),
          title: p.title,
          description: p.description,
          recurrence: {
            frequency: p.frequency as MaintenanceFrequency,
            interval: p.interval || 1,
            startDate: p.start_date,
            endDate: p.end_date
          },
          createdAt: p.created_at,
          status: p.status as 'ACTIVE' | 'CANCELLED',
          syndicId: p.syndic_id ? String(p.syndic_id) : undefined
        }));
        setMaintenancePlans(mappedPlans);
      }

      if (role !== 'SYNDIC' && can('users.view')) {
        try {
          if (can('stats.view')) {
            const stats = await dataService.getSuperAdminStats();
            setSuperAdminStats(stats);
          }

          const users = await dataService.getAllUsers();
          setAllUsers(users.map((u: any) => ({
            id: String(u.id),
            firstName: u.name.split(' ')[0] || '',
            lastName: u.name.split(' ').slice(1).join(' ') || '',
            email: u.email,
            phone: u.phone || '',
            role: u.role,
            status: u.status,
            createdAt: u.created_at,
            companyName: u.company_name
          })));

          // Update professionals list
          setProfessionals(users.filter((u: any) => u.role === 'PROFESSIONAL' && u.status === 'APPROVED').map((u: any) => ({
            id: String(u.id),
            companyName: u.company_name || u.name,
            contactPerson: u.name,
            phone: u.phone || '',
            landline: '',
            email: u.email,
            address: ''
          })));

          // Update admins list from allUsers where role is ADMIN and status is APPROVED
          setAdmins(users.filter((u: any) => u.role === 'ADMIN' && u.status === 'APPROVED').map((u: any) => ({
            id: String(u.id),
            firstName: u.name.split(' ')[0] || '',
            lastName: u.name.split(' ').slice(1).join(' ') || '',
            email: u.email,
            phone: u.phone || '',
            createdAt: u.created_at
          })));

        } catch (err) {
          console.error("Failed to fetch superadmin specific data:", err);
          setLoadErrors(prev => [...prev, `users/stats (${(err as any)?.response?.status ?? 'no response'})`]);
        }
      }

    } catch (error) {
      console.error("Failed to fetch dynamic data:", error);
      setLoadErrors(prev => [...prev, 'dashboard data']);
    } finally {
      if (!silent || isNewest()) setIsRefreshing(false);
    }
  };

  useEffect(() => {
    refreshGlobalData(true);
  }, [role]);

  // Keep the lists in step with what others do (a technician completing a job on the phone, another admin...):
  // every minute, and whenever the page comes back (tablets and phones suspend background tabs for hours).
  // Not while an intervention is open: its form must not change under the user's hands; closing it refreshes.
  const refreshRef = useRef(refreshGlobalData);
  refreshRef.current = refreshGlobalData;
  const slipOpenRef = useRef(false);
  slipOpenRef.current = !!selectedInterventionId;
  const lastAutoRefresh = useRef(0);
  useEffect(() => {
    if (!role) return;
    const refreshIfVisible = (minGapMs: number) => {
      if (document.visibilityState !== 'visible' || slipOpenRef.current) return;
      if (Date.now() - lastAutoRefresh.current < minGapMs) return;
      lastAutoRefresh.current = Date.now();
      refreshRef.current(true);
    };
    const timer = window.setInterval(() => refreshIfVisible(30000), 60000);
    const onBack = () => refreshIfVisible(5000);
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
    window.addEventListener('pageshow', onBack); // iPad Safari restoring the page from its cache
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
      window.removeEventListener('pageshow', onBack);
    };
  }, [role]);

  // An intervention was closed: show what changed meanwhile
  const prevSelectedId = useRef<string | null>(null);
  useEffect(() => {
    if (prevSelectedId.current && !selectedInterventionId && role) refreshRef.current(true);
    prevSelectedId.current = selectedInterventionId;
  }, [selectedInterventionId, role]);

  // Notifications come from the server (the same ones the phone gets): load them after login and keep them fresh
  useEffect(() => {
    if (!role) {
      setNotifications([]);
      return;
    }
    let cancelled = false;
    const loadNotifications = async () => {
      try {
        const rows: any[] = await dataService.getNotifications();
        if (cancelled || !Array.isArray(rows)) return;
        const fromServer: AppNotification[] = rows.map(n => ({
          id: `srv-${n.id}`,
          serverId: Number(n.id),
          targetIds: [],
          buildingId: '',
          buildingAddress: '',
          interventionId: n.data?.intervention_id ? String(n.data.intervention_id) : undefined,
          title: n.title,
          title_en: n.title_en ?? undefined,
          title_fr: n.title_fr ?? undefined,
          title_nl: n.title_nl ?? undefined,
          body: n.body ?? undefined,
          body_en: n.body_en ?? undefined,
          body_fr: n.body_fr ?? undefined,
          body_nl: n.body_nl ?? undefined,
          type: String(n.type || 'UPDATED'),
          timestamp: n.created_at,
          read: !!n.is_read,
        }));
        // keep the local-only ones (e-mail ingestion results); replace everything that came from the server
        setNotifications(prev => [...prev.filter(n => !n.serverId), ...fromServer]
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
      } catch (e) {
        console.error('Failed to load notifications:', e);
      }
    };
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 30000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [role]);





  useEffect(() => {
    localStorage.setItem('vanakel_processed_emails', JSON.stringify(processedEmailIds));
  }, [processedEmailIds]);

  useEffect(() => {
    localStorage.setItem('vanakel_signup_requests', JSON.stringify(signupRequests));
  }, [signupRequests]);

  useEffect(() => {
    localStorage.setItem('vanakel_admins', JSON.stringify(admins));
  }, [admins]);

  // --- Derived Data & Maintenance Occurrences Logic ---
  const t = TRANSLATIONS[lang];

  const getUpcomingOccurrences = (plan: MaintenancePlan): Intervention[] => {
    const occurrences: Intervention[] = [];
    const now = new Date();
    const startDate = new Date(plan.recurrence.startDate);
    const endDate = new Date(plan.recurrence.endDate);
    let currentDate = startDate;

    while (currentDate <= endDate) {
      const scheduledTime = currentDate.getTime();
      const visibleFromTime = scheduledTime - (7 * 24 * 60 * 60 * 1000);
      const nowTime = now.getTime();

      if (nowTime >= visibleFromTime && nowTime <= (scheduledTime + (24 * 60 * 60 * 1000))) {
        occurrences.push({
          id: `occ-${plan.id}-${scheduledTime}`,
          buildingId: plan.buildingId,
          title: plan.title,
          category: 'General',
          sector: 'GENERAL',
          description: plan.description || 'Maintenance recurrent',
          scheduledDate: currentDate.toISOString(),
          status: 'PENDING',
          notes: [],
          photos: [],
          documents: [],
          proId: '',
          sourceType: 'MAINTENANCE_PLAN',
          maintenancePlanId: plan.id,
          isMaintenanceOccurrence: true
        });
      }

      if (plan.recurrence.frequency === 'YEARLY') {
        currentDate = new Date(currentDate.setFullYear(currentDate.getFullYear() + 1));
      } else if (plan.recurrence.frequency === 'MONTHLY') {
        currentDate = new Date(currentDate.setMonth(currentDate.getMonth() + 1));
      } else if (plan.recurrence.frequency === 'QUARTERLY') {
        currentDate = new Date(currentDate.setMonth(currentDate.getMonth() + 3));
      } else { break; }
    }
    return occurrences;
  };

  const allInterventions = useMemo(() => {
    const occurrences = maintenancePlans.filter(p => p.status === 'ACTIVE').flatMap(getUpcomingOccurrences);
    return [...interventions, ...occurrences];
  }, [interventions, maintenancePlans]);

  const stats = useMemo(() => ({
    missions: missions.filter(m => m.status === 'PENDING').length,
    ongoing: allInterventions.filter(i => i.status === 'PENDING').length,
    delayed: allInterventions.filter(i => i.status === 'DELAYED').length,
    completed: allInterventions.filter(i => i.status === 'COMPLETED').length,
    // work a technician sent in, waiting for the admin's validation
    toValidate: reviewQueue(interventions).length,
  }), [missions, allInterventions, interventions]);

  const chartData = useMemo(() => {
    const months = 6;
    const data = [];
    const now = new Date();
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthLabel = d.toLocaleString(lang === 'FR' ? 'fr-FR' : lang === 'NL' ? 'nl-NL' : 'en-US', { month: 'short' });
      const count = interventions.filter(int => {
        const intDate = new Date(int.createdAt || int.scheduledDate);
        return intDate.getMonth() === d.getMonth() && intDate.getFullYear() === d.getFullYear();
      }).length;
      data.push({ name: monthLabel, value: count, comparison: Math.floor(Math.random() * 5) + 2 });
    }
    return data;
  }, [interventions, lang]);

  const handleLogout = () => {
    clearAuthUser();
    localStorage.removeItem('vanakel_authToken');
    setRole(null);
    localStorage.removeItem('vanakel_role');
    localStorage.removeItem('vanakel_userName');
    localStorage.removeItem('vanakel_isApproved');
    navigate('/');
  };

  const handleProfileUpdate = async (formData: FormData) => {
    try {
      const response = await authService.updateProfile(formData);
      if (response.success) {
        const newName = formData.get('name') as string;
        if (newName) {
          setUserName(newName);
          localStorage.setItem('vanakel_userName', newName);
        }

        // Refresh full user data to sync image and other fields
        const email = localStorage.getItem('vanakel_userEmail');
        if (email) {
          const profileRes = await authService.getProfile(email);
          if (profileRes.success) {
            setFullUserData(profileRes.user);
          }
        }

        addToast("Profile Updated", response.message || "Your profile has been saved successfully.");
      } else {
        addToast("Update Failed", response.message || "Could not update your profile.");
      }
    } catch (error) {
      addToast("Error", "An unexpected error occurred while updating your profile.");
    }
  };


  // --- Handlers ---
  const addToast = (title: string, message: string) => {
    const id = Date.now().toString();
    setToastMessages(prev => [...prev, { id, title, message }]);
  };

  const handleEmailIngestion = async () => {
    setIsIngesting(true);
    try {
      let emailsToProcess: IncomingEmail[] = [];
      try {
        const response = await dataService.getEmails();
        if (response && response.emails && response.emails.length > 0) {
          emailsToProcess = response.emails.map((e: Email) => ({
            messageId: e.message_id,
            from: e.from_address,
            subject: e.subject || '(No Subject)',
            body: e.body_text || '',
            receivedAt: e.received_at,
            attachments: [] // Attachments mapping can be added if backend supports it
          }));
        }
      } catch (err) {
        console.warn("Could not fetch real emails, using mocks for demo.", err);
      }

      const result = await runEmailIngestion(buildings, interventions, missions, processedEmailIds, lang, emailsToProcess, syndics);
      setBuildings(prev => [...prev, ...result.newBuildings]);
      setMissions(prev => [...prev, ...result.newMissions]);
      setEmailLogs(prev => [...prev, ...result.logs]);
      setProcessedEmailIds(prev => [...prev, ...result.logs.filter(l => l.status === 'PROCESSED' || l.status === 'NEEDS_REVIEW' || l.status === 'IGNORED').map(l => l.messageId)]);

      const errorLogs = result.logs.filter(l => l.status === 'ERROR');
      if (errorLogs.length > 0) {
        errorLogs.forEach(err => {
          const hash = `${err.from}-${err.subject}-${err.reason}`;
          const now = Date.now();
          if (!lastErrorRef.current || lastErrorRef.current.hash !== hash || (now - lastErrorRef.current.time > 60000)) {
            setNotifications(prev => [{
              id: `err-notif-${now}`, targetIds: ['ADMIN'], buildingId: '', buildingAddress: 'System',
              title: 'Erreur de lecture email', type: 'EMAIL_INGESTION_ERROR', timestamp: new Date().toISOString(), read: false
            }, ...prev]);
            lastErrorRef.current = { hash, time: now };
          }
        });
      }

      if (result.newMissions.length > 0) {
        addToast(t.email_ingestion_mission, `${result.newMissions.length} new mission(s) created from emails.`);
        setNotifications(prev => [{
          id: Date.now().toString(), targetIds: ['ADMIN'], buildingId: '', buildingAddress: 'New Locations',
          title: 'New Missions via Email', type: 'EMAIL_INGESTION', timestamp: new Date().toISOString(), read: false
        }, ...prev]);
      } else {
        addToast("Ingestion Complete", "No new relevant missions found.");
      }
    } catch (e) {
      addToast("Error", "Critical ingestion failure.");
    } finally { setIsIngesting(false); }
  };

  const handleSignupSubmit = (request: SignupRequest) => {
    setSignupRequests(prev => [...prev, request]);

    const name = `${request.firstName} ${request.lastName}`;
    setRole(request.role);
    localStorage.setItem('vanakel_role', request.role);
    setUserName(name);
    localStorage.setItem('vanakel_userName', name);
    localStorage.setItem('vanakel_userEmail', request.email);

    // Every new registration (Admin or Syndic) needs approval
    setIsApproved(false);
    localStorage.setItem('vanakel_isApproved', 'false');

    setIsTourActive(true);
    addToast(t.signup, t.signupSuccess);

    navigate('/pending-approval');
  };



  const handleApproveRequest = async (request: SignupRequest) => {
    try {
      await dataService.approveUser(request.id);

      if (request.role === 'ADMIN') {
        setAdmins(prev => [...prev, {
          id: request.id, firstName: request.firstName, lastName: request.lastName,
          email: request.email, phone: request.phone, createdAt: new Date().toISOString()
        }]);
      } else {
        setSyndics(prev => [...prev, {
          id: request.id, companyName: request.companyName || `${request.firstName} ${request.lastName}`,
          contactPerson: `${request.firstName} ${request.lastName}`, email: request.email, phone: request.phone,
          address: '', landline: ''
        }]);
      }
      setSignupRequests(prev => prev.filter(r => r.id !== request.id));
      addToast(t.approve, t.createAdminSuccess || 'User approved successfully.');
      refreshGlobalData(true);
    } catch (error) {
      console.error('Failed to approve user', error);
      addToast('Error', 'Failed to approve user.');
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    try {
      await dataService.rejectUser(requestId);
      setSignupRequests(prev => prev.filter(r => r.id !== requestId));
      addToast('Success', 'User rejected.');
      refreshGlobalData(true);
    } catch (error) {
      console.error('Failed to reject user', error);
      addToast('Error', 'Failed to reject user.');
    }
  };

  const handleCreateAdmin = async (adminData: Omit<AdminUser, 'id' | 'createdAt'>) => {
    try {
      const response = await dataService.createAdmin(adminData);
      if (response && response.success) {
        setAdmins(prev => [...prev, {
          ...adminData,
          id: String(response.user.id),
          createdAt: response.user.created_at || new Date().toISOString()
        }]);
        addToast(t.createAdmin, t.createAdminSuccess);
        // Refresh allUsers and stats too
        refreshGlobalData(true);
      }
    } catch (error: any) {
      console.error('Failed to create admin', error);
      const data = error?.response?.data;
      addToast('Error', data?.message || Object.values(data?.errors || {}).flat()[0] as string || 'Failed to create admin account.');
    }
  };

  const handleInterventionUpdate = async (updated: any, skipApi = false) => {
    try {
      // If skipApi is true, we just update local state because the API was already called by the child component
      if (skipApi) {
        // `updated` is the server's answer to the save (snake_case): map it like the list, so the status, the
        // photos and the report date are right on every screen at once (Ongoing, Reports, the dashboard)
        const saved = mapApiIntervention(updated);
        setInterventions(prev => prev.map(i => i.id === saved.id ? {
          ...saved,
          assignedToAdmin: saved.assignedToAdmin || isAdminAssignee(saved.proId || i.proId),
        } : i));
        refreshGlobalData(true); // and the server's latest for everything else (counts, missions, other users' work)
        return;
      }

      let payload: any = {
        status: updated.status,
        pro_id: updated.proId || updated.pro_id ? String(updated.proId || updated.pro_id) : null,
        scheduled_date: updated.scheduledDate || updated.scheduled_date,
        admin_feedback: updated.adminFeedback || updated.admin_feedback,
        on_site_contact_name: updated.onSiteContactName || updated.on_site_contact_name,
        on_site_contact_phone: updated.onSiteContactPhone || updated.on_site_contact_phone,
        on_site_contact_email: updated.onSiteContactEmail || updated.on_site_contact_email,
        delay_reason: updated.delayReason || updated.delay_reason,
        delay_details: updated.delayDetails || updated.delay_details,
        delayed_reschedule_date: updated.delayedRescheduleDate || updated.delayed_reschedule_date,
        completed_at: updated.completedAt || updated.completed_at,
        syndic_id: updated.syndicId || updated.syndic_id ? String(updated.syndicId || updated.syndic_id) : null
      };

      // Ensure we don't send empty strings for optional date/numeric fields that should be null
      if (payload.scheduled_date === "") payload.scheduled_date = null;
      if (payload.delayed_reschedule_date === "") payload.delayed_reschedule_date = null;
      if (payload.completed_at === "") payload.completed_at = null;
      if (payload.syndic_id === "null" || payload.syndic_id === "") payload.syndic_id = null;
      if (payload.pro_id === "null" || payload.pro_id === "") payload.pro_id = null;

      // Check for new files added in UI
      const hasFiles = (updated.addedPhotos && updated.addedPhotos.length > 0) ||
        (updated.addedDocuments && updated.addedDocuments.length > 0);

      if (hasFiles) {
        const formData = new FormData();
        Object.entries(payload).forEach(([key, value]) => {
          if (value !== undefined && value !== null) {
            formData.append(key, value as string);
          }
        });

        if (updated.addedPhotos) {
          updated.addedPhotos.forEach((file: File) => formData.append('photos[]', file));
        }
        if (updated.addedDocuments) {
          updated.addedDocuments.forEach((file: File) => formData.append('files[]', file));
        }
        payload = formData;
      }

      await dataService.updateIntervention(updated.id, payload);
      setInterventions(prev => prev.map(i => i.id === String(updated.id) ? { ...i, ...updated, id: String(updated.id), updatedAt: new Date().toISOString(), assignedToAdmin: isAdminAssignee(updated.proId ?? updated.pro_id ?? i.proId) } : i));
      refreshGlobalData(true);
      addToast(t.updated || 'Success', t.updateSuccess || 'Intervention mise à jour.');
    } catch (error) {
      console.error('Failed to update intervention:', error);
      addToast('Error', 'Failed to update intervention on server. Action aborted.');
      throw error;
    }
  };

  const handleCreateIntervention = async (payload: any) => {
    try {
      const formData = new FormData();
      formData.append('title', payload.title);
      formData.append('description', payload.description);
      formData.append('addressFull', payload.addressFull);
      formData.append('urgency', payload.urgency);
      formData.append('role', role || 'SYNDIC');
      formData.append('syndicId', payload.syndicId || '');
      formData.append('status', payload.status || 'PENDING');
      formData.append('sector', payload.sector || 'GENERAL');
      formData.append('onSiteContactName', payload.onSiteContactName || '');
      formData.append('onSiteContactPhone', payload.onSiteContactPhone || '');
      formData.append('onSiteContactEmail', payload.onSiteContactEmail || '');

      if (payload.files && payload.files.length > 0) {
        payload.files.forEach((f: File) => {
          formData.append('files[]', f);
        });
      }

      const result = await dataService.createIntervention(formData);
      const serverData = result.data;

      if (result.type === 'mission') {
        const newMission: Mission = {
          id: String(serverData.id),
          buildingId: String(serverData.building_id),
          requestedBy: serverData.requested_by,
          title: serverData.title,
          category: serverData.category,
          sector: serverData.sector,
          description: serverData.description,
          status: serverData.status as any,
          timestamp: serverData.created_at,
          urgency: serverData.urgency as Urgency,
          onSiteContactName: serverData.on_site_contact_name,
          onSiteContactPhone: serverData.on_site_contact_phone,
          onSiteContactEmail: serverData.on_site_contact_email,
          syndicId: serverData.syndic_id ? String(serverData.syndic_id) : undefined,
          documents: (serverData.documents || []).map((d: any) => ({
            id: String(d.id),
            name: d.file_name,
            type: 'OTHER',
            status: 'APPROVED',
            url: `${STORAGE_BASE_URL}/${d.file_path}`,
            timestamp: d.created_at
          }))
        };
        setMissions(prev => [newMission, ...prev]);
        addToast(t.mission_approved, newMission.title || 'Mission requested');
      } else {
        const newInt: Intervention = {
          id: String(serverData.id),
          buildingId: String(serverData.building_id),
          title: serverData.title,
          title_en: serverData.title_en,
          title_fr: serverData.title_fr,
          title_nl: serverData.title_nl,
          category: serverData.category,
          sector: serverData.sector,
          description: serverData.description,
          description_en: serverData.description_en,
          description_fr: serverData.description_fr,
          description_nl: serverData.description_nl,
          scheduledDate: serverData.scheduled_date || new Date().toISOString(),
          createdAt: serverData.created_at,
          status: serverData.status as InterventionStatus,
          notes: [],
          photos: [],
          documents: (serverData.documents || []).map((d: any) => ({
            id: String(d.id),
            name: d.file_name,
            type: 'OTHER',
            status: 'PENDING',
            url: `${STORAGE_BASE_URL}/${d.file_path}`,
            timestamp: d.created_at
          })),
          proId: '',
          urgency: serverData.urgency as Urgency,
          onSiteContactName: serverData.on_site_contact_name,
          onSiteContactPhone: serverData.on_site_contact_phone,
          onSiteContactEmail: serverData.on_site_contact_email,
          syndicId: serverData.syndic_id ? String(serverData.syndic_id) : undefined,
          sourceType: 'MANUAL'
        };
        setInterventions(prev => [newInt, ...prev]);
        addToast(t.manual_intervention_created, newInt.title);
      }

      // Re-fetch data to sync auto-created buildings
      const apiBuildings = await dataService.getBuildings();
      if (apiBuildings && apiBuildings.length > 0) setBuildings(apiBuildings);

      setShowCreateModal(false);
    } catch (error) {
      console.error('Backend failed:', error);
      addToast("Error", "Action failed. Please try again later.");
      setShowCreateModal(false);
    }
  };






  const handleCreateMaintenance = async (plan: Omit<MaintenancePlan, 'id' | 'createdAt' | 'status'>) => {
    try {
      await dataService.createMaintenancePlan(plan);
      addToast(t.maintenance || 'Maintenance', 'Plan recurrent créé.');
      refreshGlobalData(true);
    } catch (error) {
      console.error("Failed to create maintenance plan:", error);
      addToast('Error', 'Failed to create maintenance plan.');
    }
  };

  const handleDeleteMaintenance = async () => {
    if (deletePlanId) {
      try {
        await dataService.deleteMaintenancePlan(deletePlanId);
        setDeletePlanId(null);
        addToast(t.maintenance || 'Maintenance', 'Plan supprimé.');
        refreshGlobalData(true);
      } catch (error) {
        console.error("Failed to delete maintenance plan:", error);
        addToast('Error', 'Failed to delete maintenance plan.');
      }
    }
  };

  const handleApproveMission = async (mission: Mission, scheduledDate?: string, assignedUserId?: string) => {
    try {
      const response = await dataService.approveMission(mission.id, scheduledDate, assignedUserId);
      const serverIntervention = response.intervention;

      const newInt: Intervention = {
        id: String(serverIntervention.id),
        buildingId: String(serverIntervention.building_id),
        title: serverIntervention.title,
        category: serverIntervention.category,
        sector: serverIntervention.sector as Sector,
        description: serverIntervention.description,
        scheduledDate: serverIntervention.scheduled_date || new Date().toISOString(),
        createdAt: serverIntervention.created_at,
        status: serverIntervention.status as InterventionStatus,
        notes: [],
        photos: [],
        documents: (serverIntervention.documents || []).map((d: any) => ({
          id: String(d.id),
          name: d.file_name,
          type: 'OTHER',
          status: 'APPROVED',
          url: `${STORAGE_BASE_URL}/${d.file_path}`,
          timestamp: d.created_at
        })),
        proId: String(serverIntervention.pro_id || ''),
        assignedToAdmin: !!serverIntervention.assigned_to_admin || isAdminAssignee(serverIntervention.pro_id ? String(serverIntervention.pro_id) : ''),
        urgency: serverIntervention.urgency as Urgency,
        onSiteContactName: serverIntervention.on_site_contact_name,
        onSiteContactPhone: serverIntervention.on_site_contact_phone,
        onSiteContactEmail: serverIntervention.on_site_contact_email,
        sourceType: 'MANUAL'
      };

      setInterventions(prev => [newInt, ...prev]);
      setMissions(prev => prev.filter(m => m.id !== mission.id));
      addToast(t.mission_approved, mission.title || 'Mission approved');
    } catch (error) {
      console.error('Failed to approve mission:', error);
      addToast("Error", "Action failed. Please try again later.");
    }
  };

  const handleRejectMission = async (missionId: string) => {
    try {
      await dataService.rejectMission(missionId);
      setMissions(prev => prev.filter(m => m.id !== missionId));
      addToast(t.mission_rejected, 'Mission rejected');
    } catch (error) {
      console.error('Failed to reject mission:', error);
      addToast("Error", "Action failed. Please try again later.");
    }
  };

  const handleDeleteMission = async (missionId: string) => {
    try {
      await dataService.deleteMission(missionId);
      setMissions(prev => prev.filter(m => m.id !== missionId));
      addToast(t.mission_deleted || 'Mission deleted', '');
    } catch (error: any) {
      console.error('Failed to delete mission:', error);
      addToast("Error", error?.response?.data?.message || "Action failed. Please try again later.");
    }
  };

  const handleUpdateMission = async (id: string, payload: any) => {
    try {
      const response = await dataService.updateMission(id, payload);
      const updatedMission = response.mission;
      
      setMissions(prev => prev.map(m => m.id === id ? {
        ...m,
        ...updatedMission,
        id: String(updatedMission.id),
        buildingId: updatedMission.building_id ? String(updatedMission.building_id) : m.buildingId,
        extractedAddress: updatedMission.extracted_address,
        syndicId: updatedMission.syndic_id ? String(updatedMission.syndic_id) : m.syndicId
      } : m));

      addToast('Success', response.message || t.mission_updated);
      refreshGlobalData(true); // a typed address may have created a new building
    } catch (error: any) {
      console.error('Failed to update mission:', error);
      addToast('Error', error?.response?.data?.message || t.mission_update_failed);
      throw error; // the edit form stays open with what was typed
    }
  };

  const handleEditMaintenance = async (id: string, plan: Partial<MaintenancePlan>) => {
    try {
      await dataService.updateMaintenancePlan(id, plan);
      addToast('Success', 'Maintenance plan updated successfully');
      refreshGlobalData(true);
    } catch (error) {
      console.error('Update failed:', error);
      addToast('Error', 'Failed to update maintenance plan.');
    }
  };

  const handleStatClick = (type: any) => {
    let title = '';
    let items: (Intervention | Mission)[] = [];
    if (type === 'MISSIONS') { title = t.kpi_missions; items = missions.filter(m => m.status === 'PENDING'); }
    else if (type === 'ONGOING') { title = t.ongoing; items = allInterventions.filter(i => i.status === 'PENDING'); }
    else if (type === 'DELAYED') { title = t.delayed; items = allInterventions.filter(i => i.status === 'DELAYED'); }
    else if (type === 'COMPLETED') { title = t.completed; items = allInterventions.filter(i => i.status === 'COMPLETED'); }
    else if (type === 'VALIDATION') { title = t.to_validate; items = reviewQueue(interventions); }
    setListModal({ isOpen: true, title, items });
  };

  const handleOpenMaintenance = (buildingId: string) => {
    setSelectedInterventionId(null);
    setPreSelectedBuildingForMaintenance(buildingId);
    setShowCreateMaintenanceModal(true);
  };



  // --- Render ---
  const selectedBuilding = selectedBuildingId ? buildings.find(b => b.id === selectedBuildingId) : null;
  const selectedIntervention = selectedInterventionId ? allInterventions.find(i => i.id === selectedInterventionId) : null;
  const selectedIntBuilding = selectedIntervention ? buildings.find(b => b.id === selectedIntervention.buildingId) : undefined;
  const selectedIntPro = selectedIntBuilding?.linkedProfessionalId ? professionals.find(p => p.id === selectedIntBuilding.linkedProfessionalId) : undefined;
  const selectedIntSyndic = selectedIntervention?.syndicId
    ? syndics.find(s => s.id === selectedIntervention.syndicId)
    : (selectedIntBuilding?.linkedSyndicId ? syndics.find(s => s.id === selectedIntBuilding.linkedSyndicId) : undefined);

  return (
    <>
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={
          <HomePage
            onSelect={(r) => navigate(`/login/${r.toLowerCase()}`)}
            lang={lang}
            setLang={setLang}
            onSignup={(role) => navigate('/signup', { state: { role } })}
            onSuperAdminLogin={() => navigate('/superadmin/login')}
            role={role}
            isApproved={isApproved}
            userName={userName}
          />

        } />


        <Route path="/login/:roleLabel" element={
          // the syndic portal is no longer offered: an old /login/syndic link goes back to the choice
          location.pathname.includes('syndic') ? <Navigate to="/" replace /> :
          <LoginPage
            role={location.pathname.includes('professional') ? 'PROFESSIONAL' : 'ADMIN'}
            lang={lang}
            onLogin={(name, resolvedEmail, token, user) => {
              // Technicians use the staff portal too, but retain their role for role-specific UI.
              const r: Role = user?.role === 'PROFESSIONAL' ? 'PROFESSIONAL' : 'ADMIN';
              setRole(r);
              localStorage.setItem('vanakel_role', r);
              setUserName(name || 'Vanakel User');
              localStorage.setItem('vanakel_userName', name || 'Vanakel User');
              if (resolvedEmail) {
                localStorage.setItem('vanakel_userEmail', resolvedEmail);
              }
              if (token) {
                localStorage.setItem('vanakel_authToken', token);
              }
              setAuthUser(user);
              if (user?.id) setMe({ id: String(user.id), name: user.name, email: user.email, role: user.role });
              
              const isUserApproved = user?.status === 'APPROVED' || user?.status === 'ACTIVE' || !token;
              setIsApproved(isUserApproved);
              localStorage.setItem('vanakel_isApproved', String(isUserApproved));
              
              if (isUserApproved) {
                setIsTourActive(true);
                navigate('/admin/dashboard');
              } else {
                navigate('/pending-approval');
              }
            }}
            onBack={() => navigate('/')}
          />
        } />

        {/* Self-signup is disabled: accounts are created by an admin / super admin */}
        <Route path="/signup" element={<Navigate to="/" replace />} />

        <Route path="/superadmin/login" element={
          <SuperAdminLogin
            lang={lang}
            onLogin={(name, resolvedEmail, token, user) => {
              setAuthUser(user);
              if (user?.id) setMe({ id: String(user.id), name: user.name, email: user.email, role: user.role });
              setRole('SUPERADMIN');
              localStorage.setItem('vanakel_role', 'SUPERADMIN');
              setUserName(name || 'Super Admin');
              localStorage.setItem('vanakel_userName', name || 'Super Admin');
              if (resolvedEmail) {
                localStorage.setItem('vanakel_userEmail', resolvedEmail);
              }
              if (token) {
                localStorage.setItem('vanakel_authToken', token);
              }
              setIsApproved(true);
              localStorage.setItem('vanakel_isApproved', 'true');
              navigate('/superadmin/dashboard');
            }}
            onBack={() => navigate('/')}
          />
        } />

        <Route path="/pending-approval" element={
          role && !isApproved ? (
            <PendingApprovalPage
              lang={lang}
              onLogout={handleLogout}
              onApproved={() => {
                localStorage.setItem('vanakel_isApproved', 'true');
                window.location.replace(role === 'SYNDIC' ? '/syndic/dashboard' : '/admin/dashboard');
              }}
            />
          ) : (
            <Navigate to="/" replace />
          )
        } />

        <Route path="/:rolePrefix/*" element={
          !role ? <Navigate to="/" replace /> : (
            !isApproved && role !== 'SUPERADMIN' ? <Navigate to="/pending-approval" replace /> : (
              <div className="flex h-screen bg-brand-black text-zinc-300 font-sans selection:bg-brand-green/30 overflow-hidden">
                <Sidebar
                  role={role}
                  stats={stats}
                  t={t}
                  isIngesting={isIngesting}
                  setIsTourActive={setIsTourActive}
                  setRole={handleLogout}
                />
                <div className="flex-1 flex flex-col h-full min-w-0 bg-brand-black">
                  <Header
                    role={role}
                    lang={lang}
                    setLang={setLang}
                    notifications={notifications}
                    setNotifications={setNotifications}
                    showNotifications={showNotifications}
                    setShowNotifications={setShowNotifications}
                    setSelectedInterventionId={setSelectedInterventionId}
                    onToggleMobileMenu={() => setIsMobileMenuOpen(true)}
                    t={t}
                    userName={userName}
                    userImageUrl={fullUserData?.image_url}
                  />

                  <MobileSidebar
                    isOpen={isMobileMenuOpen}
                    onClose={() => setIsMobileMenuOpen(false)}
                    role={role}
                    stats={stats}
                    t={t}
                    isIngesting={isIngesting}
                    setIsTourActive={setIsTourActive}
                    setRole={handleLogout}
                    activeTab={(() => {
                      const path = location.pathname;
                      const parts = path.split('/');
                      if (parts.length > 2 && parts[2] === 'dashboard') return 'dashboard';
                      return parts.pop() || 'dashboard';
                    })()}
                    handleTabClick={(tab) => {
                      if (tab === 'contact_us') {
                        window.open('/#contact', '_blank');
                        return;
                      }
                      let prefix = 'admin';
                      if (role === 'SYNDIC') prefix = 'syndic';
                      else if (role === 'SUPERADMIN') prefix = 'superadmin';
                      if (tab === 'dashboard') navigate(`/${prefix}/dashboard`);
                      else navigate(`/${prefix}/${tab}`);
                    }}
                  />

                  <main className="flex-1 overflow-y-auto p-4 md:p-8 pb-24 md:pb-8 relative scroll-smooth">
                    <Routes>
                      <Route path="dashboard" element={
                        role === 'SYNDIC' ? (
                          <SyndicDashboard
                            stats={stats}
                            allInterventions={allInterventions}
                            chartData={chartData}
                            onCreateIntervention={() => setShowCreateModal(true)}
                            onSelectIntervention={setSelectedInterventionId}
                            onViewFullHistory={() => navigate('/syndic/management')}
                            onRefresh={() => refreshGlobalData(false)}
                            isRefreshing={isRefreshing}
                            lang={lang}
                            t={t}
                          />

                        ) : role === 'SUPERADMIN' ? (
                          <Navigate to="../super_admin" replace />
                        ) : (
                          <AdminDashboard
                            stats={stats}
                            chartData={chartData}
                            showCompare={showCompare}
                            setShowCompare={setShowCompare}
                            allInterventions={allInterventions}
                            onStatClick={handleStatClick}
                            onCreateIntervention={() => setShowCreateModal(true)}
                            onSelectIntervention={setSelectedInterventionId}
                            buildings={buildings}
                            professionals={professionals}
                            syndics={syndics}
                            onViewFullHistory={() => navigate('/admin/reports')}
                            lang={lang}
                            t={t}
                          />
                        )
                      } />
                      <Route index element={<Navigate to="dashboard" replace />} />

                      <Route path="super_admin" element={
                        role === 'SUPERADMIN' ? (
                          <SuperAdminDashboard
                            requests={signupRequests}
                            admins={admins}
                            allUsers={allUsers}
                            stats={superAdminStats}
                            interventions={allInterventions}
                            missions={missions}
                            buildings={buildings}
                            onApprove={handleApproveRequest}
                            onReject={handleRejectRequest}
                            onCreateAdmin={handleCreateAdmin}
                            onRefresh={() => refreshGlobalData()}
                            lang={lang}
                          />
                        ) : (
                          <Navigate to="dashboard" replace />
                        )
                      } />
                      <Route path="management" element={
                        role === 'SYNDIC' ? (
                          <ReportsPage interventions={allInterventions} buildings={buildings} professionals={professionals} syndics={syndics} onViewIntervention={setSelectedInterventionId} lang={lang} />
                        ) : isTechnician || role === 'ADMIN' ? (
                          <Navigate to="dashboard" replace />
                        ) : (
                          <GestionPage buildings={buildings} interventions={allInterventions} missions={missions} syndics={syndics} professionals={professionals} lang={lang} />
                        )
                      } />
                      <Route path="reports" element={role !== 'SYNDIC' && can('reports.view') ? <ReportsPage interventions={allInterventions} buildings={buildings} professionals={professionals} syndics={syndics} onViewIntervention={setSelectedInterventionId} lang={lang} /> : <Navigate to="/syndic/management" replace />} />
                      <Route path="email_ingestion" element={role === 'SUPERADMIN' && can('emails.manage') ? <EmailIngestionPage isIngesting={isIngesting} onIngestClick={handleEmailIngestion} emailLogs={emailLogs} lang={lang} t={t} /> : <Navigate to="dashboard" replace />} />
                      <Route path="emails" element={role !== 'SYNDIC' && can('emails.view') ? <EmailsPage lang={lang} /> : <Navigate to="dashboard" replace />} />
                      <Route path="emails/:id" element={role !== 'SYNDIC' && can('emails.view') ? <EmailDetailPage lang={lang} /> : <Navigate to="dashboard" replace />} />
                      <Route path="notifications" element={
                        <SyndicNotificationsPage
                          notifications={notifications}
                          onNotificationClick={(id, intId) => {
                            setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
                            if (intId) setSelectedInterventionId(intId);
                          }}
                          lang={lang}
                          t={t}
                        />
                      } />


                      <Route path="ongoing" element={
                        <OngoingInterventions
                          interventions={allInterventions}
                          buildings={buildings}
                          syndics={syndics}
                          onSelect={setSelectedInterventionId}
                          t={t}
                          lang={lang}
                          onRefresh={() => refreshGlobalData()}
                          isRefreshing={isRefreshing}
                          isTechnician={isTechnician}
                          canVerifySubmissions={can('interventions.reopen')}
                        />
                      } />

                      <Route path="completed" element={
                        !isTechnician && can('interventions.view') ? (
                          <CompletedMissionsPage interventions={allInterventions} buildings={buildings} professionals={professionals} onSelect={setSelectedInterventionId} lang={lang} />
                        ) : <Navigate to="dashboard" replace />
                      } />

                      <Route path="missions" element={
                        !can('missions.view') ? <Navigate to="dashboard" replace /> :
                        <MissionsPage
                          missions={missions}
                          buildings={buildings}
                          syndics={syndics}
                          onCreateClick={() => setShowCreateModal(true)}
                          onApprove={(m) => setMissionActionModal({ type: 'APPROVE', mission: m })}
                          onReject={(m) => setMissionActionModal({ type: 'REJECT', mission: m })}
                          onUpdate={handleUpdateMission}
                          onDelete={handleDeleteMission}
                          t={t}
                          role={role || 'SYNDIC'}
                          lang={lang}
                          onRefresh={() => refreshGlobalData()}
                          isRefreshing={isRefreshing}
                        />

                      } />
                      <Route path="profile" element={<ProfilePage userName={userName} role={role || 'SYNDIC'} t={t} onLogout={handleLogout} onUpdateProfile={handleProfileUpdate} userData={fullUserData} />} />

                      <Route path="entretien_list" element={role !== 'SYNDIC' && !isTechnician && can('maintenance.view') ? <MaintenancePage lang={lang} maintenancePlans={maintenancePlans} buildings={buildings} syndics={syndics} onCreateClick={(bid) => { setPreSelectedBuildingForMaintenance(bid); setShowCreateMaintenanceModal(true); }} onEditClick={setEditMaintenancePlan} onDeleteClick={setDeletePlanId} t={t} /> : <Navigate to="dashboard" replace />} />

                      <Route path="settings" element={<div className="flex flex-col items-center justify-center h-full text-zinc-600">Settings Module under construction</div>} />
                      <Route path="ai-settings" element={can('settings.ai') ? <AiSettingsPage lang={lang} t={t} /> : <Navigate to="dashboard" replace />} />
                      <Route path="push-notifications" element={can('notifications.broadcast') ? <PushNotificationsPage lang={lang} /> : <Navigate to="dashboard" replace />} />
                      <Route path="contacts" element={can('contacts.view') ? <ContactsPage lang={lang} /> : <Navigate to="dashboard" replace />} />
                      <Route path="team" element={can('team.view') ? <TeamPage lang={lang} /> : <Navigate to="dashboard" replace />} />
                      <Route path="access" element={can('users.view') ? <AccessPage lang={lang} /> : <Navigate to="dashboard" replace />} />
                    </Routes>
                  </main>
                </div>
                <BottomNav role={role} stats={stats} t={t} />



                {/* Modals */}
                {selectedBuilding && (
                  <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
                    <div className="w-full max-w-5xl h-[90vh] overflow-y-auto rounded-3xl">
                      <BuildingProfile building={selectedBuilding} professionals={professionals} syndics={syndics} interventions={interventions.filter(i => i.buildingId === selectedBuildingId)} onClose={() => { setSelectedBuildingId(null); setProfileInitialTab('data'); }} lang={lang} onUpdateBuilding={() => { }} onAddIntervention={(i) => setInterventions(prev => [i, ...prev])} onUpdateIntervention={() => { }} onOpenIntervention={setSelectedInterventionId} initialTab={profileInitialTab} maintenancePlans={maintenancePlans.filter(p => p.buildingId === selectedBuildingId)} />
                    </div>
                  </div>
                )}
                {/* Intervention Slip Overlay */}
                {selectedInterventionId && selectedIntervention && (
                  <InterventionSlip
                    key={selectedIntervention.id}
                    intervention={selectedIntervention}
                    building={buildings.find(b => b.id === selectedIntervention.buildingId)!}
                    professional={professionals.find(p => p.id === selectedIntervention.proId)}
                    syndic={selectedIntSyndic}
                    syndics={syndics}
                    professionals={professionals}
                    selfUserId={currentUserId}
                    selfUserName={me?.name || userName}
                    selfUserEmail={me?.email || localStorage.getItem('vanakel_userEmail') || undefined}
                    lang={lang}
                    onClose={() => setSelectedInterventionId(null)}
                    onUpdate={handleInterventionUpdate}
                    onOpenMaintenance={(bid) => { setPreSelectedBuildingForMaintenance(bid); setShowCreateMaintenanceModal(true); }}
                    role={role || 'SYNDIC'}
                    readOnly={location.pathname.includes('/reports') || location.pathname.includes('/management')}
                  />
                )}
                {showCreateModal && <CreateInterventionModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} onCreate={handleCreateIntervention} onSyndicCreate={(s) => setSyndics(prev => [...prev, s])} buildings={buildings} syndics={syndics} lang={lang} role={role || 'SYNDIC'} userName={userName} />}

                {showCreateMaintenanceModal && <CreateMaintenanceModal isOpen={showCreateMaintenanceModal} onClose={() => setShowCreateMaintenanceModal(false)} onCreate={handleCreateMaintenance} buildings={buildings} initialBuildingId={preSelectedBuildingForMaintenance} lang={lang} />}
                {editMaintenancePlan && (
                  <EditMaintenanceModal
                    isOpen={!!editMaintenancePlan}
                    onClose={() => setEditMaintenancePlan(null)}
                    onUpdate={handleEditMaintenance}
                    plan={editMaintenancePlan}
                    buildings={buildings}
                    lang={lang}
                  />
                )}
                {listModal.isOpen && <DashboardListModal isOpen={listModal.isOpen} onClose={() => setListModal(prev => ({ ...prev, isOpen: false }))} title={listModal.title} items={listModal.items} buildings={buildings} syndics={syndics} onItemClick={(id, type) => { setListModal(prev => ({ ...prev, isOpen: false })); if (type === 'INTERVENTION') setSelectedInterventionId(id); }} lang={lang} />}
                {isTourActive && (
                  <OnboardingTour
                    isActive={isTourActive}
                    onClose={() => setIsTourActive(false)}
                    lang={lang}
                    currentTab={location.pathname.split('/').pop() || 'dashboard'}
                    onTabChange={(t) => {
                      const prefix = role === 'SYNDIC' ? 'syndic' : 'admin';
                      navigate(t === 'dashboard' ? `/${prefix}/dashboard` : `/${prefix}/${t}`);
                    }}
                  />
                )}


                {missionActionModal && (
                  <MissionActionModal type={missionActionModal.type} mission={missionActionModal.mission} missionDate={missionDate} setMissionDate={setMissionDate} assignableUsers={allUsers.filter(u => (u.role === 'PROFESSIONAL' || u.role === 'ADMIN') && u.status === 'APPROVED').map(u => ({ id: u.id, name: `${u.firstName} ${u.lastName}`.trim(), email: u.email, role: u.role }))} selfUser={currentUserId && can('missions.approve') ? { id: currentUserId, name: me?.name || userName, email: me?.email || localStorage.getItem('vanakel_userEmail') || undefined, role: me?.role || (role as string) } : undefined} assignedUserId={missionAssignee} setAssignedUserId={setMissionAssignee} onCancel={() => { setMissionActionModal(null); setMissionAssignee(''); }} onConfirm={() => { if (missionActionModal.type === 'APPROVE') handleApproveMission(missionActionModal.mission, missionDate, missionAssignee); else handleRejectMission(missionActionModal.mission.id); setMissionActionModal(null); setMissionDate(''); setMissionAssignee(''); }} t={t} />
                )}
                {deletePlanId && (
                  <ConfirmationModal is onClose={() => setDeletePlanId(null)} onConfirm={handleDeleteMaintenance} title={t.confirmDeleteTitle || 'Confirm Deletion'} message={t.confirmDeleteMaintMsg || 'Delete this maintenance plan?'} confirmLabel={t.btnDelete || 'Delete'} cancelLabel={t.btnCancel || 'Cancel'} />
                )}
              </div>
            )
          )
        } />


        {/* Catch all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes >
      {loadErrors.length > 0 && role && (
        <div role="alert" className="fixed top-3 left-1/2 -translate-x-1/2 z-[10001] max-w-[92vw] flex items-center gap-3 bg-red-950/95 border border-red-500/40 text-red-200 text-xs font-bold px-4 py-3 rounded-xl shadow-xl">
          <span>Couldn't load: {loadErrors.join(', ')}.</span>
          <button onClick={() => refreshGlobalData()} className="px-3 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-white">Retry</button>
          <button onClick={() => setLoadErrors([])} aria-label="Dismiss" className="text-red-300 hover:text-white">✕</button>
        </div>
      )}
      <ToastContainer toasts={toastMessages} onRemove={(id) => setToastMessages(prev => prev.filter(t => t.id !== id))} />
    </>
  );
};

export default App;
