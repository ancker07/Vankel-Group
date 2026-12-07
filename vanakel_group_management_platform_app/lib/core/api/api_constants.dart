class ApiConstants {
  // Use 10.0.2.2 for Android Emulator to access localhost
  // Use your local IP (e.g., 192.168.1.x) for physical devices
  // Override for tests: flutter run --dart-define=API_BASE_URL=http://10.0.2.2:8000/api
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://api.vanakelgroup.com/api',
  );
  static String get host => baseUrl.replaceFirst(RegExp(r'/api/?$'), '');
  static const int connectTimeout = 30000;
  static const int receiveTimeout = 30000;

  // Auth Endpoints
  static const String login = '/login';
  static const String signup = '/signup';
  static const String sendOtp = '/send-otp';
  static const String verifyOtp = '/verify-otp';
  static const String checkStatus = '/check-status';
  static const String profileUpdate = '/profile/update';
  static const String profileDetails = '/profile/details';
  static const String changePassword = '/change-password';
  static const String updateFcmToken = '/update-fcm-token';
  static const String updateLocale = '/update-locale';
  static const String updateLocation = '/location';

  // User Endpoints
  static const String pendingUsers = '/users/pending';
  static const String approveUser = '/users/{id}/approve';
  static const String rejectUser = '/users/{id}/reject';

  // Intervention Endpoints
  static const String interventions = '/interventions';
  static const String interventionUpdate = '/interventions/{id}';
  static const String sendReport = '/interventions/{id}/send-report';
  static const String approveIntervention = '/interventions/{id}/approve';
  static const String buildings = '/buildings';
  static const String syndics = '/syndics';
  static const String maintenancePlans = '/maintenance-plans';

  // Mission Endpoints
  static const String missions = '/missions';
  static const String missionUpdate = '/missions/{id}';
  static const String approveMission = '/missions/{id}/approve';
  static const String rejectMission = '/missions/{id}/reject';

  // AI Endpoints
  static const String improveNote = '/ai/improve';
  static const String transcribe = '/ai/transcribe';
  static const String transcribeStatus = '/ai/transcribe/status';
  static const String locationPreview = '/locations/preview';

  static String getStorageUrl(String? path) {
    if (path == null || path.isEmpty) return '';
    if (path.startsWith('http')) {
      // If it contains localhost, replace it with the live host
      if (path.contains('localhost')) {
        final relativePath = path
            .replaceFirst(RegExp(r'http://localhost(:\d+)?/storage/'), '')
            .replaceFirst(RegExp(r'http://localhost(:\d+)?/'), '');
        return '$host/storage/$relativePath';
      }
      return path;
    }
    return '$host/storage/$path';
  }
}
