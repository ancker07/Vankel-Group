import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { Intervention, Building, Professional, Syndic, Language } from '@/types';
import { DELAY_REASONS } from '@/utils/constants';
import { reportPhotoDocuments } from '@/lib/interventionSync';
import headerLogo from '@/assets/report_header_logo.jpg';

// Extending jsPDF with autotable plugin
declare module 'jspdf' {
    interface jsPDF {
        autoTable: (options: any) => jsPDF;
    }
}

const DATE_LOCALES: Record<string, string> = { EN: 'en-GB', FR: 'fr-BE', NL: 'nl-BE' };

/**
 * jsPDF's built-in fonts only cover Latin-1. Emails and notes often contain
 * typographic quotes, dashes, "…" or emoji, which would come out as garbage.
 * Map the common ones to plain equivalents and replace anything else outside Latin-1.
 */
export const pdfSafeText = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/[‘’‚′]/g, "'")
        .replace(/[“”„″]/g, '"')
        .replace(/[–—−]/g, '-')
        .replace(/…/g, '...')
        .replace(/€/g, 'EUR')
        .replace(/[   ]/g, ' ')
        .replace(/[​-‍﻿]/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[^\n\t\x20-\x7E¡-ÿ]/gu, '?');
};

/** Title / description are stored in all three languages: use the report's language, else the original. */
const localizedField = (item: any, field: 'title' | 'description', lang: Language): string => {
    const translated = item?.[`${field}_${lang.toLowerCase()}`];
    return typeof translated === 'string' && translated.trim() ? translated : item?.[field] ?? '';
};

/** "no_access" -> "Accès impossible" / "Geen toegang" / "No access" (unknown values are kept). */
const delayReasonLabel = (reason: string | undefined, lang: Language): string => {
    if (!reason) return '';
    const found = DELAY_REASONS.find(r => r.id === String(reason).toLowerCase());
    return found ? found[lang] : String(reason);
};

const formatDate = (value: string | undefined, lang: Language): string => {
    if (!value) return '';
    const d = new Date(value);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString(DATE_LOCALES[lang] || 'en-GB');
};

/** Fetches an image (e.g. the bundled logo) as a data URL; undefined if it cannot be loaded. */
export const loadImageAsDataUrl = async (url: string): Promise<string | undefined> => {
    try {
        const response = await fetch(url);
        if (!response.ok) return undefined;
        const blob = await response.blob();
        return await new Promise<string | undefined>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(blob);
        });
    } catch {
        return undefined;
    }
};

const imageFormat = (dataUrl: string): 'PNG' | 'JPEG' => (dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG');

/**
 * Shrinks a picture to at most `maxSide` px on its longest side (re-encoded as JPEG) so a report with
 * 5-6 phone photos stays a reasonable size. Returns the original if it cannot be processed.
 */
const shrinkImage = (dataUrl: string, maxSide = 1400, quality = 0.82): Promise<string> =>
    new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
            if (scale === 1 && dataUrl.startsWith('data:image/jpeg')) return resolve(dataUrl);
            try {
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                const ctx = canvas.getContext('2d');
                if (!ctx) return resolve(dataUrl);
                ctx.fillStyle = '#ffffff'; // transparent PNGs would turn black as JPEG
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            } catch {
                resolve(dataUrl);
            }
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
    });

/** The report's labels (the PDF follows the selected language, like the app's report). */
const REPORT_LABELS: Record<Language, Record<string, string>> = {
    FR: {
        reportTitle: 'Rapport Vanakel Group',
        reference: 'Référence',
        date: "Date d'intervention",
        address: 'Adresse',
        manager: 'Gestionnaire',
        technician: 'Technicien',
        description: 'Description de la demande',
        technicianReport: 'Rapport du technicien',
        delay: 'Motif du retard',
        delayReason: 'Motif',
        newDate: 'Nouvelle date',
        photoAnnex: 'ANNEXE PHOTOGRAPHIQUE',
        photo: 'Photo',
    },
    NL: {
        reportTitle: 'Rapport Vanakel Group',
        reference: 'Referentie',
        date: 'Datum van interventie',
        address: 'Adres',
        manager: 'Beheerder',
        technician: 'Technicus',
        description: 'Beschrijving van de aanvraag',
        technicianReport: 'Verslag van de technicus',
        delay: 'Reden van vertraging',
        delayReason: 'Reden',
        newDate: 'Nieuwe datum',
        photoAnnex: 'FOTOBIJLAGE',
        photo: 'Foto',
    },
    EN: {
        reportTitle: 'Report Vanakel Group',
        reference: 'Reference',
        date: 'Intervention date',
        address: 'Address',
        manager: 'Property manager',
        technician: 'Technician',
        description: 'Description of the request',
        technicianReport: "Technician's report",
        delay: 'Reason for delay',
        delayReason: 'Reason',
        newDate: 'New date',
        photoAnnex: 'PHOTO APPENDIX',
        photo: 'Photo',
    },
};

const labelsFor = (lang: Language) => REPORT_LABELS[lang] || REPORT_LABELS.FR;

/** "Rapport Vanakel Group AO-3008" (FR, NL) / "Report Vanakel Group AO-3008" (EN). */
export const reportTitle = (lang: Language, reference?: string): string => {
    const ref = pdfSafeText(reference).trim();
    return ref ? `${labelsFor(lang).reportTitle} ${ref}` : labelsFor(lang).reportTitle;
};

/** "Rapport_Vanakel_Group_AO-3008.pdf": the customer's reference (else the intervention id), safe as a file name. */
export const reportFileName = (intervention: Pick<Intervention, 'id' | 'reference'>, lang: Language): string => {
    const name = pdfSafeText(intervention.reference).trim() || String(intervention.id ?? '');
    const safe = name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    return `${lang === 'EN' ? 'Report' : 'Rapport'}_Vanakel_Group_${safe || 'report'}.pdf`;
};

// The look of the client's own report (VANAKEL-GROUP SRL sample): brand green headings and rules, grey rows.
const GREEN: [number, number, number] = [32, 136, 60];
const INK: [number, number, number] = [38, 43, 46];
const ROW_SHADE: [number, number, number] = [232, 236, 234];
const COMPANY = 'VANAKEL-GROUP SRL';
const COMPANY_ADDRESS = 'Excelsiorlaan 36-38 | 1930 Zaventem';
const COMPANY_CONTACT = 'info@vanakelgroup.be | 0475 99 99 09';
const LOGO_RATIO = 625 / 1228; // height / width of the report logo
/** A description longer than this goes below the fields table (a table row cannot continue on the next page). */
const MAX_DESCRIPTION_IN_TABLE = 700;

/** Builds the intervention report, laid out like the client's sample report. */
export const generateInterventionPDF = async (
    intervention: Intervention,
    building: Building | undefined,
    professional: Professional | undefined,
    syndic: Syndic | undefined,
    lang: Language,
    logoBase64?: string,
    savePdf: boolean = true,
    fileName?: string,
    /** Captions typed but not saved yet, by photo URL (they win over the saved captions) */
    captions: Record<string, string> = {},
) => {
    const labels = labelsFor(lang);
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 17;
    const contentWidth = pageWidth - margin * 2;
    const bottom = pageHeight - 30; // keeps text clear of the footer

    const logo = (await loadImageAsDataUrl(headerLogo)) || logoBase64;
    const reference = pdfSafeText(intervention.reference).trim();
    const workDate = formatDate(intervention.completedAt || intervention.submittedAt || intervention.scheduledDate, lang);
    const apiProfessional: any = (intervention as any).professional;
    const technician = pdfSafeText(professional?.companyName || apiProfessional?.name || apiProfessional?.company_name).trim();
    const syndicName = pdfSafeText(syndic?.companyName || intervention.extractedSyndicName).trim();
    const manager = [syndicName, pdfSafeText(syndic?.contactPerson).trim()].filter(Boolean).join(' - ');
    const city = pdfSafeText(building?.city).trim();
    const street = pdfSafeText(building?.address).trim();
    const address = [street, city && city.toLowerCase() !== 'unknown' && !street.toLowerCase().includes(city.toLowerCase()) ? city : '']
        .filter(Boolean).join(', ');
    const description = pdfSafeText(localizedField(intervention, 'description', lang)).trim();
    const descriptionInTable = description.length <= MAX_DESCRIPTION_IN_TABLE && description.split('\n').length < 12;
    const technicianReport = pdfSafeText(
        intervention.adminFeedback ||
        (intervention as any).admin_feedback ||
        (intervention.notes && intervention.notes.length > 0 ? intervention.notes[intervention.notes.length - 1]?.content : ''),
    ).trim();
    const isDelayed = String(intervention.status || '') === 'DELAYED';
    const delayReason = delayReasonLabel(intervention.delayReason || (intervention as any).delay_reason, lang);
    const delayDetails = pdfSafeText(intervention.delayDetails || (intervention as any).delay_details).trim();

    // The photos: the ones just added (intervention.photos) and the ones taken for the work, each with its caption
    const photoDocuments = reportPhotoDocuments(intervention, intervention.documents || []);
    const photoSources = [
        ...photoDocuments.map(d => ({ url: d.url, caption: captions[d.url] ?? d.caption ?? '' })),
        ...(intervention.photos || []).map(url => ({ url, caption: captions[url] ?? '' })),
    ].filter((p, index, all) => !!p.url && all.findIndex(o => o.url === p.url) === index);
    const photos = (await Promise.all(photoSources.map(async source => {
        const dataUrl = await loadImageAsDataUrl(source.url);
        return dataUrl ? { image: await shrinkImage(dataUrl), caption: pdfSafeText(source.caption).replace(/\s+/g, ' ').trim() } : undefined;
    }))).filter((photo): photo is { image: string; caption: string } => !!photo);

    let y = 0;
    const ensureSpace = (needed: number) => {
        if (y + needed > bottom) {
            doc.addPage();
            y = margin + 5;
        }
    };
    const setText = (size: number, bold = false, color: [number, number, number] = INK) => {
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        doc.setFontSize(size);
        doc.setTextColor(...color);
    };
    /** Writes wrapped text line by line, continuing on the next page when needed. */
    const writeParagraphs = (text: string, lineHeight = 5) => {
        for (const paragraph of text.split('\n')) {
            if (!paragraph.trim()) {
                y += 2;
                continue;
            }
            for (const line of doc.splitTextToSize(paragraph, contentWidth) as string[]) {
                ensureSpace(lineHeight);
                doc.text(line, margin, y);
                y += lineHeight;
            }
            y += 1;
        }
    };
    const drawLogo = (width: number, top: number) => {
        if (!logo) return 0;
        try {
            const height = width * LOGO_RATIO;
            doc.addImage(logo, imageFormat(logo), (pageWidth - width) / 2, top, width, height);
            return height;
        } catch (e) {
            console.warn('Failed to add logo to PDF', e);
            return 0;
        }
    };

    // 1. Logo and title
    y = 12 + drawLogo(72, 12) + 10;
    setText(16, true);
    for (const line of doc.splitTextToSize(reportTitle(lang, reference).toUpperCase(), contentWidth) as string[]) {
        doc.text(line, margin, y);
        y += 7;
    }
    y += 3;

    // 2. The fields at the top: reference and request (from the mission e-mail), date, address, manager, technician
    const rows: [string, string][] = [
        [labels.reference, reference || '-'],
        [labels.date, workDate || '-'],
        [labels.address, address || '-'],
        [labels.manager, manager || '-'],
        ...(technician ? [[labels.technician, technician] as [string, string]] : []),
        ...(description && descriptionInTable ? [[labels.description, description] as [string, string]] : []),
    ];
    const labelWidth = 52;
    const valueWidth = contentWidth - labelWidth - 6;
    rows.forEach(([label, value], index) => {
        setText(10);
        const lines = value.split('\n').flatMap(part => doc.splitTextToSize(part || ' ', valueWidth) as string[]);
        const height = Math.max(1, lines.length) * 4.8 + 4;
        ensureSpace(height);
        if (index % 2 === 0) {
            doc.setFillColor(...ROW_SHADE);
            doc.rect(margin, y, contentWidth, height, 'F');
        }
        setText(10, true);
        doc.text(pdfSafeText(label), margin + 3, y + 5.5);
        setText(10);
        lines.forEach((line, n) => doc.text(line, margin + labelWidth + 3, y + 5.5 + n * 4.8));
        y += height;
    });

    if (description && !descriptionInTable) {
        y += 6;
        setText(10, true);
        ensureSpace(10);
        doc.text(pdfSafeText(labels.description), margin, y);
        y += 6;
        setText(10);
        writeParagraphs(description);
    }

    y += 5;
    doc.setDrawColor(...GREEN);
    doc.setLineWidth(0.6);
    doc.line(margin, y, pageWidth - margin, y);
    doc.setLineWidth(0.2);
    y += 9;

    // 3. The technician's report, then the delay
    let section = 0;
    const sectionTitle = (title: string) => {
        ensureSpace(16);
        setText(12.5, true, GREEN);
        doc.text(`${++section}. ${pdfSafeText(title)}`, margin, y);
        y += 7;
        setText(10.5);
    };
    if (technicianReport) {
        sectionTitle(labels.technicianReport);
        writeParagraphs(technicianReport);
        y += 4;
    }
    if (isDelayed && (delayReason || delayDetails || intervention.delayedRescheduleDate)) {
        sectionTitle(labels.delay);
        if (delayReason) writeParagraphs(`${labels.delayReason}: ${pdfSafeText(delayReason)}`);
        if (delayDetails) writeParagraphs(delayDetails);
        const newDate = formatDate(intervention.delayedRescheduleDate, lang);
        if (newDate) writeParagraphs(`${labels.newDate}: ${newDate}`);
    }

    // 4. Photo annex: two photos per row, each caption directly under its photo
    if (photos.length > 0) {
        doc.addPage();
        y = 12 + drawLogo(44, 12) + 9;
        setText(14, true);
        doc.text(pdfSafeText(labels.photoAnnex), margin, y);
        y += 5.5;
        setText(9, false, [90, 95, 98]);
        const subtitle = [[address, reference].filter(Boolean).join(' - '), workDate].filter(Boolean).join(' | ');
        if (subtitle) doc.text(subtitle, margin, y);
        y += 9;

        const gap = 8;
        const cellWidth = (contentWidth - gap) / 2;
        const maxImageHeight = 88;
        const prepared = photos.map((photo, index) => {
            try {
                const properties = doc.getImageProperties(photo.image);
                const scale = Math.min(cellWidth / properties.width, maxImageHeight / properties.height);
                const caption = photo.caption ? `${labels.photo} ${index + 1} - ${photo.caption}` : `${labels.photo} ${index + 1}`;
                setText(9);
                const captionLines = doc.splitTextToSize(caption, cellWidth) as string[];
                return { ...photo, width: properties.width * scale, height: properties.height * scale, captionLines };
            } catch (error) {
                console.warn('Failed to add intervention photo to PDF', error);
                return null;
            }
        }).filter((item): item is NonNullable<typeof item> => item !== null);

        for (let start = 0; start < prepared.length; start += 2) {
            const row = prepared.slice(start, start + 2);
            const rowHeight = Math.max(...row.map(item => item.height + 4 + item.captionLines.length * 4.2));
            ensureSpace(rowHeight + 8);
            row.forEach((item, column) => {
                const cellX = margin + column * (cellWidth + gap);
                doc.addImage(item.image, imageFormat(item.image), cellX + (cellWidth - item.width) / 2, y, item.width, item.height);
                setText(9);
                item.captionLines.forEach((line, n) =>
                    doc.text(line, cellX + cellWidth / 2, y + item.height + 5 + n * 4.2, { align: 'center' }));
            });
            y += rowHeight + 8;
        }
    }

    // 5. Footer: the company on the first page, one line and the page number on the others
    const pageCount = doc.getNumberOfPages();
    for (let page = 1; page <= pageCount; page++) {
        doc.setPage(page);
        doc.setDrawColor(...GREEN);
        doc.setLineWidth(0.5);
        if (page === 1) {
            doc.line(margin, pageHeight - 24, pageWidth - margin, pageHeight - 24);
            setText(10, true, GREEN);
            doc.text(COMPANY, pageWidth / 2, pageHeight - 18, { align: 'center' });
            setText(8.5, false, [90, 95, 98]);
            doc.text(COMPANY_ADDRESS, pageWidth / 2, pageHeight - 13.5, { align: 'center' });
            doc.text(COMPANY_CONTACT, pageWidth / 2, pageHeight - 9.5, { align: 'center' });
        } else {
            doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16);
            setText(8.5, false, [90, 95, 98]);
            doc.text(`${COMPANY} | ${COMPANY_CONTACT}`, pageWidth / 2, pageHeight - 11, { align: 'center' });
            doc.text(String(page), pageWidth - margin, pageHeight - 7, { align: 'right' });
        }
        doc.setLineWidth(0.2);
    }

    doc.setProperties({ title: reportTitle(lang, reference), author: COMPANY });
    if (savePdf) {
        doc.save(fileName || reportFileName(intervention, lang));
    }

    return doc;
};
