import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/services/pdf_service.dart';
import '../../../core/services/report_photos.dart';
import '../../../core/utils/translation_helper.dart';
import 'pdf_viewer_screen.dart';
import '../../../l10n/app_localizations.dart';
import '../../intervention/domain/intervention.dart';
import '../../intervention/presentation/providers/intervention_provider.dart';

/// What counts as a report (completed or delayed work), the latest work first: a task finished just now is on top,
/// whatever date it was planned for. The Reports page and the dashboard show the same order.
List<Intervention> latestReports(Iterable<Intervention> interventions) => interventions
    .where((i) => i.status == InterventionStatus.completed || i.status == InterventionStatus.delayed)
    .toList()
  ..sort((a, b) => (b.updatedAt ?? b.scheduledDate).compareTo(a.updatedAt ?? a.scheduledDate));

/// Builds the report PDF of [item]: the names (syndic, technician, building) and the technician's photos with their
/// captions. [captions] (by document id) and [extraPhotos] are what the admin has on screen and not yet saved.
/// A list this role may not load, a weak connection or a photo that does not download only leaves that part out:
/// it never stops (or holds up) the report.
Future<Uint8List> buildReportPdf(
  WidgetRef ref,
  Intervention item, {
  required String lang,
  Map<String, String> captions = const {},
  List<ReportPhoto> extraPhotos = const [],
}) async {
  final repository = ref.read(interventionRepositoryProvider);
  Future<List<dynamic>> names(FutureProvider<List<dynamic>> provider, Future<List<dynamic>> Function() request) async {
    final known = ref.read(provider).value;
    if (known != null) return known;
    try {
      return await request().timeout(const Duration(seconds: 10));
    } catch (e) {
      debugPrint('Report: a list could not be loaded: $e');
      return const [];
    }
  }

  dynamic find(List<dynamic> items, String? id) =>
      id == null ? null : items.firstWhere((x) => x is Map && x['id']?.toString() == id, orElse: () => null);

  final results = await Future.wait<dynamic>([
    names(buildingListProvider, repository.getBuildings),
    names(syndicListProvider, repository.getSyndics),
    names(professionalListProvider, repository.getProfessionals),
    loadReportPhotos(item, captions: captions),
  ]);

  return PdfService.buildInterventionReport(
    intervention: item,
    building: find(results[0] as List<dynamic>, item.buildingId),
    syndic: find(results[1] as List<dynamic>, item.syndicId),
    professional: find(results[2] as List<dynamic>, item.proId),
    lang: lang,
    photos: [...results[3] as List<ReportPhoto>, ...extraPhotos],
  );
}

/// The title shown above the report ("Rapport Vanakel Group AO-3008", else the intervention's title).
String reportScreenTitle(BuildContext context, Intervention item) {
  final lang = Localizations.localeOf(context).languageCode;
  if (item.reference != null) return PdfService.reportTitle(lang, item.reference);
  return TranslationHelper.getLocalizedField(
    context: context, enValue: item.titleEn, frValue: item.titleFr, nlValue: item.titleNl, fallback: item.title,
  );
}

/// Opens the PDF report of an intervention (what the user wants from a report, not the detail screen), inside the
/// app: many Android tablets have no PDF app, so handing it to another app showed nothing there.
Future<void> openInterventionReport(BuildContext context, WidgetRef ref, Intervention item) async {
  final l10n = AppLocalizations.of(context)!;
  final messenger = ScaffoldMessenger.of(context);
  final navigator = Navigator.of(context, rootNavigator: true);
  final lang = Localizations.localeOf(context).languageCode;
  final title = reportScreenTitle(context, item);
  messenger.hideCurrentSnackBar();
  messenger.showSnackBar(
    SnackBar(content: Text(l10n.pdfGenerating), duration: const Duration(seconds: 2)),
  );

  try {
    final bytes = await buildReportPdf(ref, item, lang: lang);
    messenger.hideCurrentSnackBar();
    await PdfViewerScreen.open(
      navigator,
      bytes: bytes,
      fileName: PdfService.fileNameFor(item.id, reference: item.reference, lang: lang),
      title: title,
    );
  } catch (e) {
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(content: Text(l10n.pdfError(e.toString())), backgroundColor: Colors.red),
    );
  }
}
