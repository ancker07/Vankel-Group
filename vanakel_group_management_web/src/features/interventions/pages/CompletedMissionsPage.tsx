import React, { useMemo, useState } from 'react';
import AdminBadge from '@/components/common/AdminBadge';
import { CheckCircle2, MapPin, User, Calendar, Search, ChevronRight, Lock, ShieldCheck, BadgeCheck } from 'lucide-react';
import { reviewQueue } from '@/lib/interventionSync';
import { can } from '@/lib/permissions';
import { Intervention, Building, Professional, Language } from '@/types';
import { TRANSLATIONS } from '@/utils/constants';

interface CompletedMissionsPageProps {
    interventions: Intervention[];
    buildings: Building[];
    professionals: Professional[];
    onSelect: (id: string) => void;
    lang: Language;
}

/**
 * "End of mission": every completed intervention, newest first. They are read-only except for admins.
 * For the admins, the work technicians sent in comes first ("To validate", the oldest first): they check it, correct it
 * and approve it, which makes it completed.
 */
const CompletedMissionsPage: React.FC<CompletedMissionsPageProps> = ({ interventions, buildings, professionals, onSelect, lang }) => {
    const t = TRANSLATIONS[lang];
    const [search, setSearch] = useState('');

    const completed = useMemo(() => interventions
        .filter(i => i.status === 'COMPLETED')
        .filter(i => {
            const b = buildings.find(b => b.id === i.buildingId);
            return `${i.title} ${b?.address || ''} ${b?.city || ''}`.toLowerCase().includes(search.toLowerCase());
        })
        .sort((a, b) => new Date(b.completedAt || b.scheduledDate).getTime() - new Date(a.completedAt || a.scheduledDate).getTime()),
        [interventions, buildings, search]);

    const matches = (i: Intervention) => {
        const b = buildings.find(b => b.id === i.buildingId);
        return `${i.title} ${i.reference || ''} ${b?.address || ''} ${b?.city || ''}`.toLowerCase().includes(search.toLowerCase());
    };
    const toValidate = useMemo(
        () => (can('interventions.reopen') ? reviewQueue(interventions).filter(matches) : []),
        [interventions, buildings, search],
    );

    const localizedTitle = (i: any) =>
        (lang === 'EN' ? i.title_en : lang === 'NL' ? i.title_nl : i.title_fr) || i.title;

    return (
        <div className="space-y-6 animate-in fade-in duration-500 max-w-6xl mx-auto pb-12 px-4 md:px-0">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h2 className="text-2xl font-black text-white uppercase tracking-tight flex items-center gap-2">
                        <CheckCircle2 className="text-brand-green" /> {t.end_of_mission || 'End of mission'} ({completed.length})
                    </h2>
                    <p className="text-zinc-500 text-sm font-medium flex items-center gap-1.5">
                        <Lock size={12} /> {t.end_of_mission_subtitle || 'Completed missions are locked. Only an admin can change them.'}
                    </p>
                </div>
                <div className="relative w-full md:w-72">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" size={16} />
                    <input
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder={t.search || 'Search...'}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-9 pr-4 py-2.5 text-sm text-white focus:border-brand-green outline-none"
                    />
                </div>
            </div>

            {toValidate.length > 0 && (
                <div className="space-y-2" id="review-queue">
                    <h3 className="text-sm font-black text-amber-400 uppercase tracking-widest flex items-center gap-2">
                        <BadgeCheck size={16} /> {t.to_validate} ({toValidate.length})
                    </h3>
                    <div className="bg-zinc-950 border border-amber-500/30 rounded-2xl divide-y divide-zinc-900">
                        {toValidate.map(i => {
                            const b = buildings.find(b => b.id === i.buildingId);
                            return (
                                <button key={i.id} onClick={() => onSelect(i.id)} className="w-full text-left p-4 flex items-center gap-4 hover:bg-zinc-900/50 transition-colors">
                                    <BadgeCheck size={20} className="text-amber-400 shrink-0" />
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex items-center gap-2 min-w-0">
                                            {i.reference && <span className="text-[10px] font-black text-amber-400 shrink-0">{i.reference}</span>}
                                            <p className="font-bold text-white truncate">{localizedTitle(i)}</p>
                                            <AdminBadge show={i.assignedToAdmin} label={t.admin_task} />
                                        </div>
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                                            <span className="flex items-center gap-1 min-w-0"><MapPin size={12} className="shrink-0" /> <span className="truncate">{b ? `${b.address}, ${b.city}` : '-'}</span></span>
                                            {i.submittedAt && (
                                                <span className="flex items-center gap-1"><User size={12} />
                                                    {(t.submitted_by_on || 'Sent by {name} on {date}')
                                                        .replace('{name}', i.submittedByName || '-')
                                                        .replace('{date}', new Date(i.submittedAt).toLocaleDateString())}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <span className="hidden sm:inline px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-400 text-[9px] font-black uppercase tracking-widest">
                                        {t.status_pending_validation}
                                    </span>
                                    <ChevronRight size={16} className="text-zinc-600 shrink-0" />
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {completed.length === 0 ? (
                <div className="p-16 text-center text-zinc-600 text-sm bg-zinc-950 border border-zinc-800 rounded-2xl">
                    {t.end_of_mission_empty || 'No completed missions yet.'}
                </div>
            ) : (
                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl divide-y divide-zinc-900">
                    {completed.map(i => {
                        const b = buildings.find(b => b.id === i.buildingId);
                        const pro = professionals.find(p => p.id === i.proId);
                        return (
                            <button key={i.id} onClick={() => onSelect(i.id)} className="w-full text-left p-4 flex items-center gap-4 hover:bg-zinc-900/50 transition-colors">
                                <CheckCircle2 size={20} className="text-brand-green shrink-0" />
                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center gap-2 min-w-0"><p className="font-bold text-white truncate">{localizedTitle(i)}</p><AdminBadge show={i.assignedToAdmin} label={t.admin_task} /></div>
                                    {i.approvedAt && i.approvedByName && (
                                        <span className="inline-flex items-center gap-1.5 mt-1 text-[10px] text-zinc-500">
                                            <ShieldCheck size={11} className="text-brand-green" />
                                            {t.approved_by_on.replace('{name}', i.approvedByName).replace('{date}', new Date(i.approvedAt).toLocaleDateString())}
                                        </span>
                                    )}
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                                        <span className="flex items-center gap-1 min-w-0"><MapPin size={12} className="shrink-0" /> <span className="truncate">{b ? `${b.address}, ${b.city}` : '-'}</span></span>
                                        <span className="flex items-center gap-1"><Calendar size={12} /> {new Date(i.completedAt || i.scheduledDate).toLocaleDateString()}</span>
                                        {pro && <span className="flex items-center gap-1"><User size={12} /> {pro.contactPerson}</span>}
                                    </div>
                                </div>
                                <ChevronRight size={16} className="text-zinc-600 shrink-0" />
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default CompletedMissionsPage;
