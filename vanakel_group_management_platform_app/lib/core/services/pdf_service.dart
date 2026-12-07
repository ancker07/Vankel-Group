import 'dart:io';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import '../../features/intervention/domain/intervention.dart';

/// Builds the intervention report PDF on the phone ("Rapport Vanakel Group <reference>", laid out like the
/// client's sample report) and opens it.
///
/// Fonts: the PDF package's built-in fonts only cover a few Western characters
/// (typographic quotes, € and accented text from emails would come out blank),
/// so Roboto is bundled and embedded.
class PdfService {
  /// Removes characters no font can draw (emoji, zero-width, control chars).
  static String clean(Object? value) {
    if (value == null) return '';
    return value
        .toString()
        .replaceAll('\r\n', '\n')
        .replaceAll('\r', '\n')
        .replaceAll(' ', ' ')
        .replaceAll(
          RegExp(
            r'[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}​-‍﻿\u0000-\u0008\u000B\u000C\u000E-\u001F]',
            unicode: true,
          ),
          '',
        )
        .trim();
  }

  /// The text in the language of the report (the title / description are stored in all three
  /// languages), else the original text.
  static String pick(
    String lang, {
    String? en,
    String? fr,
    String? nl,
    required String fallback,
  }) {
    final value = {'en': en, 'fr': fr, 'nl': nl}[lang.toLowerCase()];
    return clean((value == null || value.trim().isEmpty) ? fallback : value);
  }

  static const _delayReasons = {
    'missing_part': {
      'en': 'Missing part',
      'fr': 'Pièce manquante',
      'nl': 'Ontbrekend onderdeel',
    },
    'no_access': {
      'en': 'No access',
      'fr': 'Accès impossible',
      'nl': 'Geen toegang',
    },
    'client_unavailable': {
      'en': 'Client unavailable',
      'fr': 'Client indisponible',
      'nl': 'Klant niet beschikbaar',
    },
    'waiting_validation': {
      'en': 'Waiting validation',
      'fr': 'En attente de validation',
      'nl': 'Wacht op goedkeuring',
    },
    'weather': {
      'en': 'Bad weather',
      'fr': 'Mauvais temps',
      'nl': 'Slecht weer',
    },
    'subcontractor': {
      'en': 'Subcontractor unavailable',
      'fr': 'Sous-traitant indisponible',
      'nl': 'Onderaannemer niet beschikbaar',
    },
    'other': {'en': 'Other', 'fr': 'Autre', 'nl': 'Andere'},
  };

  /// "no_access" -> "Accès impossible" / "Geen toegang" / "No access" (unknown values are kept).
  static String delayReasonLabel(String? reason, String lang) {
    final raw = clean(reason);
    final row = _delayReasons[raw.toLowerCase()];
    return row?[const {'fr': 'fr', 'nl': 'nl'}[lang.toLowerCase()] ?? 'en'] ??
        raw;
  }

  static String _field(dynamic map, List<String> keys) {
    if (map is! Map) return '';
    for (final k in keys) {
      final v = clean(map[k]);
      if (v.isNotEmpty) return v;
    }
    return '';
  }

  /// The report's title: "Report Vanakel Group AO-3008" (EN) / "Rapport Vanakel Group AO-3008" (FR, NL).
  static String reportTitle(String lang, String? reference) {
    final ref = clean(reference);
    final title = _getLabels(lang)['reportTitle']!;
    return ref.isEmpty ? title : '$title $ref';
  }

  /// "Rapport_Vanakel_Group_AO-3008.pdf" (the customer's reference, else the intervention id), with only
  /// characters that are safe in a file name.
  static String fileNameFor(String id, {String? reference, String lang = 'fr'}) {
    final name = clean(reference).isNotEmpty ? clean(reference) : id;
    final safe = name.replaceAll(RegExp(r'[^A-Za-z0-9_-]+'), '_').replaceAll(RegExp(r'^_+|_+$'), '');
    final prefix = lang.toLowerCase() == 'en' ? 'Report_Vanakel_Group' : 'Rapport_Vanakel_Group';
    return '${prefix}_${safe.isEmpty ? 'report' : safe}.pdf';
  }

  // The look of the client's own report (VANAKEL-GROUP SRL sample): brand green headings and rules, grey rows.
  static final _green = PdfColor.fromInt(0xFF20883C);
  static final _ink = PdfColor.fromInt(0xFF262B2E);
  static final _rowShade = PdfColor.fromInt(0xFFE8ECEA);
  static const _company = 'VANAKEL-GROUP SRL';
  static const _companyAddress = 'Excelsiorlaan 36-38 | 1930 Zaventem';
  static const _companyContact = 'info@vanakelgroup.be | 0475 99 99 09';

  /// The height of [image] shown [width] wide, at most [max] (a photo without known size gets [max]).
  static double _photoHeight(pw.ImageProvider image, double width, double max) {
    final w = image.width, h = image.height;
    if (w == null || h == null || w <= 0 || h <= 0) return max;
    final height = width * h / w;
    return height > max ? max : height;
  }

  /// A description longer than this goes below the fields table (a table row cannot continue on the next page).
  static const _maxDescriptionInTable = 700;

  /// Builds the PDF document bytes (no file or UI access, so it can be tested).
  ///
  /// Layout (the client's sample): logo, the title "Rapport Vanakel Group <reference>", a table of fields (reference,
  /// date, address, manager, technician and the description of the request from the original e-mail), the
  /// technician's report in numbered sections, then a photo appendix with each photo's caption right under it.
  static Future<Uint8List> buildInterventionReport({
    required Intervention intervention,
    required dynamic building,
    required dynamic professional,
    required dynamic syndic,
    required String lang,
    List<String> photoPaths = const [],
    List<ReportPhoto> photos = const [],
  }) async {
    final labels = _getLabels(lang);

    final regular = pw.Font.ttf(
      await rootBundle.load('assets/fonts/Roboto-Regular.ttf'),
    );
    final bold = pw.Font.ttf(
      await rootBundle.load('assets/fonts/Roboto-Bold.ttf'),
    );

    pw.MemoryImage? logo;
    for (final asset in const ['assets/images/report_header_logo.jpg', 'assets/images/report_logo.jpeg']) {
      try {
        logo = pw.MemoryImage((await rootBundle.load(asset)).buffer.asUint8List());
        break;
      } catch (_) {
        // a missing logo must never block the report
      }
    }

    final pdf = pw.Document(
      theme: pw.ThemeData.withFont(base: regular, bold: bold),
      title: reportTitle(lang, intervention.reference),
      author: _company,
    );

    // numeric pattern: needs no locale data (a named locale throws until intl is initialised)
    final dateFormat = DateFormat('dd/MM/yyyy');
    final workDate = dateFormat.format(intervention.completedAt ?? intervention.submittedAt ?? intervention.scheduledDate);
    final reference = clean(intervention.reference);
    final syndicName =
        _field(syndic, ['company_name', 'companyName', 'name']).isNotEmpty
        ? _field(syndic, ['company_name', 'companyName', 'name'])
        : clean(intervention.syndicName ?? intervention.extractedSyndicName);
    final syndicPerson = _field(syndic, ['contact_person', 'contactPerson']);
    final proName =
        _field(professional, ['name', 'company_name', 'companyName']).isNotEmpty
        ? _field(professional, ['name', 'company_name', 'companyName'])
        : clean(intervention.professionalName);
    final city = _field(building, ['city']).isNotEmpty
        ? _field(building, ['city'])
        : clean(intervention.city);
    final address = [
      clean(intervention.address),
      if (city.isNotEmpty && city.toLowerCase() != 'unknown' && !clean(intervention.address).toLowerCase().contains(city.toLowerCase())) city,
    ].where((e) => e.isNotEmpty && e != 'No Address').join(', ');
    final isDelayed = intervention.status == InterventionStatus.delayed;
    final delayReason = delayReasonLabel(intervention.delayReason, lang);
    final delayDetails = clean(intervention.delayDetails);
    final technicianReport = clean(intervention.adminFeedback);
    final description = pick(
      lang,
      en: intervention.descriptionEn,
      fr: intervention.descriptionFr,
      nl: intervention.descriptionNl,
      fallback: intervention.description,
    );
    final descriptionInTable = description.length <= _maxDescriptionInTable && '\n'.allMatches(description).length < 12;

    final images = <({pw.MemoryImage image, String caption})>[];
    for (final photo in photos) {
      try {
        if (photo.bytes.isNotEmpty) images.add((image: pw.MemoryImage(photo.bytes), caption: clean(photo.caption)));
      } catch (_) {} // a picture the PDF cannot read is left out, the report still goes
    }
    for (final path in photoPaths) {
      try {
        final bytes = await File(path).readAsBytes();
        if (bytes.isNotEmpty) images.add((image: pw.MemoryImage(bytes), caption: ''));
      } catch (_) {}
    }

    // ---- building blocks -------------------------------------------------------------------------------------
    const bodyStyle = pw.TextStyle(fontSize: 10.5, lineSpacing: 2.5);

    pw.Widget fieldRow(String label, String value, int index) => pw.Container(
          color: index.isEven ? _rowShade : null,
          padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          child: pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              pw.SizedBox(
                width: 150,
                child: pw.Text(label, style: pw.TextStyle(fontSize: 10.5, fontWeight: pw.FontWeight.bold, color: _ink)),
              ),
              pw.Expanded(child: pw.Text(value, style: pw.TextStyle(fontSize: 10.5, color: _ink))),
            ],
          ),
        );

    // the description is split in lines so a long one can continue on the next page
    List<pw.Widget> paragraphs(String text) => [
          for (final line in text.split('\n'))
            line.trim().isEmpty
                ? pw.SizedBox(height: 6)
                : pw.Paragraph(text: line, style: bodyStyle, margin: const pw.EdgeInsets.only(bottom: 2)),
        ];

    var sectionNumber = 0;
    pw.Widget sectionTitle(String title) => pw.Padding(
          padding: const pw.EdgeInsets.only(top: 14, bottom: 4),
          child: pw.Text('${++sectionNumber}. $title',
              style: pw.TextStyle(fontSize: 13, fontWeight: pw.FontWeight.bold, color: _green)),
        );

    final fields = <(String, String)>[
      (labels['reference']!, reference.isEmpty ? '—' : reference),
      (labels['date']!, workDate),
      if (address.isNotEmpty) (labels['address']!, address),
      if (syndicName.isNotEmpty) (labels['manager']!, [syndicName, if (syndicPerson.isNotEmpty) syndicPerson].join(' – ')),
      if (proName.isNotEmpty) (labels['technician']!, proName),
      if (description.isNotEmpty && descriptionInTable) (labels['description']!, description),
    ];

    final photoWidth = (PdfPageFormat.a4.width - 2 * 48 - 20) / 2;
    pw.Widget photoCell(int index) {
      final photo = images[index];
      final caption = photo.caption.isEmpty
          ? '${labels['photo']!} ${index + 1}'
          : '${labels['photo']!} ${index + 1} – ${photo.caption}';
      return pw.SizedBox(
        width: photoWidth,
        child: pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.center,
          children: [
            // sized to the photo itself (at most 250 high), so a wide photo leaves no gap above its caption
            pw.SizedBox(
              width: photoWidth,
              height: _photoHeight(photo.image, photoWidth, 250),
              child: pw.Image(photo.image, fit: pw.BoxFit.contain),
            ),
            pw.SizedBox(height: 6),
            // the caption sits directly under its photo
            pw.Text(caption, textAlign: pw.TextAlign.center, style: pw.TextStyle(fontSize: 10, color: _ink)),
          ],
        ),
      );
    }

    pdf.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.fromLTRB(48, 32, 48, 24),
        maxPages: 200, // long email descriptions: the default of 20 pages would throw
        footer: (context) => _footer(context),
        build: (context) => [
          // 1. Logo and title
          if (logo != null) pw.Center(child: pw.Image(logo, width: 230)),
          pw.SizedBox(height: 16),
          pw.Text(
            reportTitle(lang, reference).toUpperCase(),
            style: pw.TextStyle(fontSize: 19, fontWeight: pw.FontWeight.bold, color: _ink),
          ),
          pw.SizedBox(height: 12),

          // 2. The fields at the top: reference and description from the mission e-mail, date, address, manager
          for (var n = 0; n < fields.length; n++) fieldRow(fields[n].$1, fields[n].$2, n),
          if (description.isNotEmpty && !descriptionInTable) ...[
            fieldRow(labels['description']!, '', fields.length),
            pw.SizedBox(height: 4),
            ...paragraphs(description),
          ],
          pw.Divider(color: _green, thickness: 1, height: 1),
          pw.SizedBox(height: 6),

          // 3. The technician's report
          if (technicianReport.isNotEmpty) ...[
            sectionTitle(labels['technicianReport']!),
            ...paragraphs(technicianReport),
          ],

          if (isDelayed && (delayReason.isNotEmpty || delayDetails.isNotEmpty || intervention.delayedRescheduleDate != null)) ...[
            sectionTitle(labels['delay']!),
            if (delayReason.isNotEmpty) pw.Paragraph(text: '${labels['delayReason']!} : $delayReason', style: bodyStyle),
            if (delayDetails.isNotEmpty) ...paragraphs(delayDetails),
            if (intervention.delayedRescheduleDate != null)
              pw.Paragraph(
                text: '${labels['newDate']!} : ${dateFormat.format(intervention.delayedRescheduleDate!)}',
                style: bodyStyle,
              ),
          ],

          // 4. Photo appendix: two photos per row, each with its own caption right under it
          if (images.isNotEmpty) ...[
            pw.NewPage(),
            if (logo != null) pw.Center(child: pw.Image(logo, width: 150)),
            pw.SizedBox(height: 12),
            pw.Text(labels['photoAnnex']!, style: pw.TextStyle(fontSize: 17, fontWeight: pw.FontWeight.bold, color: _ink)),
            pw.SizedBox(height: 4),
            pw.Text(
              [
                [if (address.isNotEmpty) address, if (reference.isNotEmpty) reference].join(' – '),
                workDate,
              ].where((e) => e.isNotEmpty).join(' | '),
              style: pw.TextStyle(fontSize: 10, color: _ink),
            ),
            pw.SizedBox(height: 18),
            for (var n = 0; n < images.length; n += 2)
              pw.Padding(
                padding: const pw.EdgeInsets.only(bottom: 22),
                child: pw.Row(
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    photoCell(n),
                    pw.SizedBox(width: 20),
                    if (n + 1 < images.length) photoCell(n + 1) else pw.SizedBox(width: photoWidth),
                  ],
                ),
              ),
          ],
        ],
      ),
    );

    return pdf.save();
  }

  /// Every page: a green rule and the company's details (the full block on the first page, one line plus the page
  /// number on the others), as on the client's sample.
  static pw.Widget _footer(pw.Context context) {
    final first = context.pageNumber == 1;
    return pw.Column(
      children: [
        pw.Divider(color: _green, thickness: 1, height: 12),
        if (first) ...[
          pw.Text(_company, style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: _green)),
          pw.Text(_companyAddress, style: pw.TextStyle(fontSize: 8, color: _ink)),
          pw.Text(_companyContact, style: pw.TextStyle(fontSize: 8, color: _ink)),
        ] else ...[
          pw.Text('$_company | $_companyContact', style: pw.TextStyle(fontSize: 8, color: _ink)),
          pw.Align(
            alignment: pw.Alignment.centerRight,
            child: pw.Text('${context.pageNumber}', style: pw.TextStyle(fontSize: 8, color: _ink)),
          ),
        ],
      ],
    );
  }

  /// Builds the report, saves it in the temporary folder and opens it in the
  /// phone's PDF viewer. Returns the result so the caller can tell the user
  /// when no PDF app is installed (the file is still created).
  static Future<OpenResult> generateInterventionReport({
    required Intervention intervention,
    required dynamic building,
    required dynamic professional,
    required dynamic syndic,
    required String lang,
  }) async {
    final bytes = await buildInterventionReport(
      intervention: intervention,
      building: building,
      professional: professional,
      syndic: syndic,
      lang: lang,
    );

    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${fileNameFor(intervention.id, reference: intervention.reference, lang: lang)}');
    await file.writeAsBytes(bytes, flush: true);

    return OpenFilex.open(
      file.path,
      type: 'application/pdf',
      uti: 'com.adobe.pdf',
    );
  }

  static Map<String, String> _getLabels(String lang) {
    switch (lang.toLowerCase()) {
      case 'fr':
        return {
          'reportTitle': 'Rapport Vanakel Group',
          'reference': 'Référence',
          'date': "Date d’intervention",
          'address': 'Adresse',
          'manager': 'Gestionnaire',
          'technician': 'Technicien',
          'description': 'Description de la demande',
          'technicianReport': 'Rapport du technicien',
          'delay': 'Motif du retard',
          'delayReason': 'Motif',
          'newDate': 'Nouvelle date',
          'photoAnnex': 'ANNEXE PHOTOGRAPHIQUE',
          'photo': 'Photo',
        };
      case 'nl':
        return {
          'reportTitle': 'Rapport Vanakel Group',
          'reference': 'Referentie',
          'date': 'Datum van interventie',
          'address': 'Adres',
          'manager': 'Beheerder',
          'technician': 'Technicus',
          'description': 'Beschrijving van de aanvraag',
          'technicianReport': 'Verslag van de technicus',
          'delay': 'Reden van vertraging',
          'delayReason': 'Reden',
          'newDate': 'Nieuwe datum',
          'photoAnnex': 'FOTOBIJLAGE',
          'photo': 'Foto',
        };
      default:
        return {
          'reportTitle': 'Report Vanakel Group',
          'reference': 'Reference',
          'date': 'Intervention date',
          'address': 'Address',
          'manager': 'Property manager',
          'technician': 'Technician',
          'description': 'Description of the request',
          'technicianReport': "Technician's report",
          'delay': 'Reason for delay',
          'delayReason': 'Reason',
          'newDate': 'New date',
          'photoAnnex': 'PHOTO APPENDIX',
          'photo': 'Photo',
        };
    }
  }
}

/// A photo for the report and the caption shown right under it.
class ReportPhoto {
  final Uint8List bytes;
  final String? caption;
  const ReportPhoto(this.bytes, {this.caption});
}
