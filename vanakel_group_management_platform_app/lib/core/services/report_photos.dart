import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import '../../features/intervention/domain/document.dart';
import '../../features/intervention/domain/intervention.dart';
import '../api/api_constants.dart';
import 'pdf_service.dart';

/// The photos the technician took for this intervention, in the order they were added. The pictures copied from the
/// original request (stored together with the intervention itself) are not part of the report: same rule as the
/// report e-mail on the server.
List<Document> reportPhotoDocuments(Intervention intervention) {
  final created = intervention.createdAt;
  return intervention.documents.where((d) {
    if (!d.isImage) return false;
    final at = d.createdAt;
    return created == null || at == null || at.difference(created).inSeconds.abs() > 5;
  }).toList();
}

/// Downloads the report photos with their captions ([captions] by document id: what the admin just typed wins over
/// the saved caption). A photo that cannot be downloaded is left out: it never stops the report.
Future<List<ReportPhoto>> loadReportPhotos(
  Intervention intervention, {
  Dio? dio,
  Map<String, String> captions = const {},
}) async {
  final client = dio ??
      Dio(BaseOptions(connectTimeout: const Duration(seconds: 15), receiveTimeout: const Duration(seconds: 30)));
  final photos = await Future.wait(reportPhotoDocuments(intervention).map((d) async {
    try {
      final response = await client.get<List<int>>(
        ApiConstants.getStorageUrl(d.filePath),
        options: Options(responseType: ResponseType.bytes),
      );
      final bytes = response.data;
      if (bytes == null || bytes.isEmpty) return null;
      return ReportPhoto(Uint8List.fromList(bytes), caption: captions[d.id] ?? d.caption);
    } catch (e) {
      debugPrint('Report photo ${d.fileName} left out: $e');
      return null;
    }
  }));
  return photos.whereType<ReportPhoto>().toList();
}
