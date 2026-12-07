import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:vanakel_group_management_platform_app/core/services/pdf_service.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/domain/document.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/domain/intervention.dart';

// a 1x1 PNG
const _png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

int _pages(List<int> bytes) => RegExp(r'/Type\s*/Page\b').allMatches(latin1.decode(bytes, allowInvalid: true)).length;

Intervention _intervention({String description = 'Court', InterventionStatus status = InterventionStatus.pending}) => Intervention(
      id: 'INT-1/2026',
      title: 'Panne ascenseur – bloc A',
      description: description,
      status: status,
      scheduledDate: DateTime(2026, 11, 4),
      address: 'Rue de la Loi 67, 1000 Bruxelles',
      adminFeedback: 'Câbles à vérifier é à ç',
      delayReason: 'NO_ACCESS',
      delayDetails: 'Locataire absent',
      onSiteContactName: 'Jean Dupont',
      onSiteContactPhone: '+32 470 00 00 00',
      documents: const [Document(id: '1', fileName: 'plan.pdf', filePath: 'documents/plan.pdf', fileType: 'application/pdf')],
    );

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('builds a valid one-page PDF', () async {
    final bytes = await PdfService.buildInterventionReport(
      intervention: _intervention(),
      building: {'city': 'Bruxelles'},
      professional: {'company_name': 'Pro SRL', 'email': 'm@p.be'},
      syndic: {'company_name': 'Syndic SA', 'email': 'a@s.be'},
      lang: 'fr',
    );
    expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
    expect(_pages(bytes), 1);
  });

  test('a very long email description continues over many pages (no TooManyPages error)', () async {
    final long = List.generate(
      900,
      (i) => 'Ligne $i : l’ascenseur “bloc A” est en panne – coût 1 200 € 🙂 ${'texte ' * 20}',
    ).join('\n');
    final bytes = await PdfService.buildInterventionReport(
      intervention: _intervention(description: long, status: InterventionStatus.delayed),
      building: null,
      professional: null,
      syndic: null,
      lang: 'nl',
    );
    expect(_pages(bytes), greaterThan(20));
  });

  test('missing building / syndic / professional data never throws', () async {
    final bytes = await PdfService.buildInterventionReport(
      intervention: _intervention(),
      building: null,
      professional: {'company_name': null},
      syndic: 'not a map',
      lang: 'en',
    );
    expect(_pages(bytes), 1);
  });

  test('clean() strips emoji and zero-width characters but keeps accents and quotes', () {
    expect(PdfService.clean('Café 🙂 d’été​ “ok”'), 'Café  d’été “ok”');
    expect(PdfService.clean(null), '');
  });

  test('file name is safe for any intervention id', () {
    expect(PdfService.fileNameFor('INT-1/2026'), 'Rapport_Vanakel_Group_INT-1_2026.pdf');
    expect(PdfService.fileNameFor('../../x'), 'Rapport_Vanakel_Group_x.pdf');
    expect(PdfService.fileNameFor(''), 'Rapport_Vanakel_Group_report.pdf');
  });

  test('the file name and title carry the customer reference, in the selected language', () {
    expect(PdfService.fileNameFor('12', reference: 'AO-3008'), 'Rapport_Vanakel_Group_AO-3008.pdf');
    expect(PdfService.fileNameFor('12', reference: 'AO-3008', lang: 'en'), 'Report_Vanakel_Group_AO-3008.pdf');
    expect(PdfService.fileNameFor('12', reference: '  '), 'Rapport_Vanakel_Group_12.pdf');
    expect(PdfService.reportTitle('fr', 'INT-36524'), 'Rapport Vanakel Group INT-36524');
    expect(PdfService.reportTitle('nl', 'INT-36524'), 'Rapport Vanakel Group INT-36524');
    expect(PdfService.reportTitle('en', 'INT-36524'), 'Report Vanakel Group INT-36524');
    expect(PdfService.reportTitle('en', null), 'Report Vanakel Group');
  });

  test('photos with captions go on a photo annex page after the report', () async {
    final photo = ReportPhoto(base64Decode(_png), caption: 'Fuite sous l’évier – vue de face');
    final bytes = await PdfService.buildInterventionReport(
      intervention: _intervention().copyWith(reference: 'INT-36524'),
      building: null,
      professional: null,
      syndic: {'company_name': 'Syndic SA', 'contact_person': 'Mme Martin'},
      lang: 'fr',
      photos: [photo, ReportPhoto(base64Decode(_png)), ReportPhoto(base64Decode(_png), caption: 'Après')],
    );
    expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
    expect(_pages(bytes), 2);
  });

  test('a photo that is not a picture is left out, the report is still built', () async {
    final bytes = await PdfService.buildInterventionReport(
      intervention: _intervention(),
      building: null,
      professional: null,
      syndic: null,
      lang: 'nl',
      photos: [ReportPhoto(Uint8List.fromList([1, 2, 3]), caption: 'kapot')],
    );
    expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
  });

  test('title, description and delay reason follow the selected language', () {
    expect(PdfService.pick('nl', en: 'Roof leak', fr: 'Fuite toiture', nl: 'Dakkanaal lek', fallback: 'orig'), 'Dakkanaal lek');
    expect(PdfService.pick('fr', en: 'Roof leak', fr: 'Fuite toiture', nl: 'Dakkanaal lek', fallback: 'orig'), 'Fuite toiture');
    expect(PdfService.pick('en', en: 'Roof leak', fr: 'Fuite toiture', nl: 'Dakkanaal lek', fallback: 'orig'), 'Roof leak');
    // a missing / blank translation falls back to the original text
    expect(PdfService.pick('nl', en: 'Roof leak', nl: '  ', fallback: 'Fuite d’origine'), 'Fuite d’origine');
    expect(PdfService.pick('de', fallback: 'orig'), 'orig');

    expect(PdfService.delayReasonLabel('no_access', 'fr'), 'Accès impossible');
    expect(PdfService.delayReasonLabel('NO_ACCESS', 'nl'), 'Geen toegang');
    expect(PdfService.delayReasonLabel('weather', 'en'), 'Bad weather');
    expect(PdfService.delayReasonLabel('something custom', 'fr'), 'something custom');
    expect(PdfService.delayReasonLabel(null, 'fr'), '');
  });
}
