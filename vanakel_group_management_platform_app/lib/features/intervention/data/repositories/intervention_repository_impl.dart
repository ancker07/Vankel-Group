import 'package:dio/dio.dart';
import '../../../../core/api/api_constants.dart';
import '../../../../core/error/exceptions.dart';
import '../../domain/intervention.dart';
import '../../domain/intervention_repository.dart';
import '../models/intervention_model.dart';

class InterventionRepositoryImpl implements InterventionRepository {
  final Dio _dio;

  InterventionRepositoryImpl(this._dio);

  // the lists are always asked from the server itself, never from a cache on the way (proxy, CDN, WebView)
  static final _noCache = Options(headers: {'Cache-Control': 'no-cache', 'Pragma': 'no-cache'});

  @override
  Future<List<Intervention>> getInterventions() async {
    try {
      final response = await _dio.get(ApiConstants.interventions, options: _noCache);
      final List<dynamic> data = response.data;
      return data
          .map((json) => InterventionModel.fromJson(json).toEntity())
          .toList();
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<Intervention> getInterventionById(String id) async {
    try {
      final response = await _dio.get('${ApiConstants.interventions}/$id');
      // The API wraps the updated record: { message, intervention: {...} }
      final body = response.data;
      final record = body is Map && body['intervention'] is Map ? body['intervention'] : body;
      return InterventionModel.fromJson(Map<String, dynamic>.from(record as Map)).toEntity();
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<Intervention> createIntervention(Map<String, dynamic> data) async {
    try {
      final response = await _dio.post(ApiConstants.interventions, data: data);
      return InterventionModel.fromJson(response.data).toEntity();
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<Intervention> updateIntervention(
    String id,
    Map<String, dynamic> data,
  ) async {
    try {
      final response = await _dio.put(
        ApiConstants.interventionUpdate.replaceFirst('{id}', id),
        data: data,
      );
      return InterventionModel.fromJson(response.data).toEntity();
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<RegisterResult> registerIntervention(String id, dynamic data) async {
    try {
      // If data is FormData, Laravel often requires a POST request with _method spoofing
      // for multipart updates to work correctly across all PHP versions.
      dynamic finalData = data;
      String method = 'PUT';

      if (data is FormData) {
        data.fields.add(MapEntry('_method', 'PUT'));
        method = 'POST';
      }

      final response = await _dio.request(
        ApiConstants.interventionUpdate.replaceFirst('{id}', id),
        data: finalData,
        options: Options(
          method: method,
          sendTimeout: const Duration(minutes: 3),
          receiveTimeout: const Duration(minutes: 2),
        ),
      );
      final body = response.data;
      final report = body is Map && body['report'] is Map
          ? ReportOutcome.fromJson(Map<String, dynamic>.from(body['report'] as Map))
          : null;
      return RegisterResult(report: report);
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<Intervention> approveIntervention(String id, FormData data) async {
    try {
      final response = await _dio.post(
        ApiConstants.approveIntervention.replaceFirst('{id}', id),
        data: data,
        options: Options(sendTimeout: const Duration(minutes: 3), receiveTimeout: const Duration(minutes: 1)),
      );
      return InterventionModel.fromJson(Map<String, dynamic>.from(response.data['intervention'] as Map)).toEntity();
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<void> sendReport(String id, Map<String, dynamic> reportData) async {
    try {
      await _dio.post(
        ApiConstants.sendReport.replaceFirst('{id}', id),
        data: reportData,
      );
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<List<dynamic>> getBuildings() async {
    try {
      final response = await _dio.get(ApiConstants.buildings);
      return response.data;
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<List<dynamic>> getSyndics() async {
    try {
      final response = await _dio.get(ApiConstants.syndics);
      return response.data;
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<List<dynamic>> getProfessionals() async {
    try {
      // Fetch all users and filter for professionals
      final response = await _dio.get('/users/all');
      final List<dynamic> data = response.data;
      return data.where((user) => user['role'] == 'PROFESSIONAL').toList();
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<String> improveNote(String text) async {
    try {
      final response = await _dio.post(
        ApiConstants.improveNote,
        data: {'text': text},
      );
      return response.data['improved_text'] ?? text;
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }

  @override
  Future<void> createMaintenancePlan(Map<String, dynamic> data) async {
    try {
      await _dio.post('/maintenance-plans', data: data);
    } on DioException catch (e) {
      throw handleDioError(e);
    }
  }
}
