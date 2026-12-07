import '../../l10n/app_localizations.dart';
import '../../features/intervention/presentation/completed_missions_screen.dart';
import '../../features/intervention/presentation/review_queue_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../features/auth/presentation/providers/auth_state_provider.dart';
import '../enums/user_role_enum.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/splash_screen.dart';
import '../../features/auth/presentation/onboarding_screen.dart';
import '../../features/auth/presentation/otp_screen.dart';
import '../../features/dashboard/admin_dashboard/admin_dashboard.dart';
import '../../features/dashboard/syndic_dashboard/syndic_dashboard.dart';
import '../../features/mission/presentation/missions_screen.dart';
import '../../features/mission/presentation/create_mission_screen.dart';
import '../../features/mission/presentation/mission_details_screen.dart';
import '../../features/intervention/presentation/interventions_screen.dart';
import '../../features/intervention/presentation/intervention_details_screen.dart';
import '../../features/auth/presentation/profile_screen.dart';
import '../../features/auth/presentation/edit_profile_screen.dart';
import '../../features/auth/presentation/waiting_approval_screen.dart';
import '../../features/notifications/presentation/notifications_screen.dart';
import '../../features/management/presentation/management_screen.dart';
import '../../features/report/presentation/reports_screen.dart';
import '../../features/mission/domain/mission.dart';
import 'mobile_access.dart';
import '../providers/mobile_access_provider.dart';
import '../../features/auth/presentation/mobile_disabled_screen.dart';
import '../../features/maintenance/presentation/maintenance_plans_screen.dart';
import '../../features/admin/presentation/emails_screen.dart';
import '../../features/admin/presentation/contacts_screen.dart';
import '../../features/admin/presentation/team_screen.dart';
import '../../features/admin/presentation/users_screen.dart';
import '../../features/admin/presentation/push_notifications_screen.dart';
import '../../features/admin/presentation/ai_settings_screen.dart';
import '../../features/admin/presentation/system_stats_screen.dart';
import '../../shared/layout/admin_layout.dart';
import '../../shared/layout/syndic_layout.dart';

final _rootNavigatorKey = GlobalKey<NavigatorState>();
final _adminShellNavigatorKey = GlobalKey<NavigatorState>();
final _syndicShellNavigatorKey = GlobalKey<NavigatorState>();

final routerProvider = Provider<GoRouter>((ref) {
  // Use a Listenable that notifies GoRouter when the AuthState changes.
  // We do NOT watch authStateProvider here to keep the GoRouter instance stable.
  final refreshListenable = GoRouterRefreshListenable(ref);

  return GoRouter(
    navigatorKey: _rootNavigatorKey,
    initialLocation: '/splash',
    refreshListenable: refreshListenable,
    errorBuilder: (context, state) => Scaffold(
      appBar: AppBar(),
      body: Center(child: Text(AppLocalizations.of(context)!.pageNotFound)),
    ),
    redirect: (context, state) {
      // The super admin can switch the whole mobile app off: then nothing else may be opened
      final switchedOff = ref.read(mobileAccessProvider).disabled;
      final offRedirect = mobileDisabledRedirect(state.uri.path, switchedOff);
      if (offRedirect != null) return offRedirect;
      if (switchedOff) return null;

      final authState = ref.read(authStateProvider);
      
      if (kDebugMode) {
        print('GoRouter Redirect: ${state.uri.path}, AuthStatus: ${authState.status}, User: ${authState.user?.email}');
      }
      final isSplashScreen = state.uri.path == '/splash';
      final isOnboarding = state.uri.path == '/onboarding';
      final isLoginPage = state.uri.path == '/login';
      final isRegisterPage = state.uri.path == '/register';
      final isOtpPage = state.uri.path == '/otp';
      final isWaitingApprovalPage = state.uri.path == '/waiting-approval';

      final isAuthPage =
          isOnboarding || isLoginPage || isRegisterPage || isOtpPage;

      // 0. Splash State: Only force Splash Screen if we are in the initial state 
      // AND not already authenticated (to avoid loops during refreshes)
      if (!authState.isSplashDone && authState.status == AuthStatus.initial) {
        // IMPORTANT: If we are already on a dashboard/protected page, DO NOT kick us out
        // during a provider refresh/rebuild. Only redirect if we ARE on splash/entry pages.
        if (state.uri.path.contains('/admin') || state.uri.path.contains('/syndic') || state.uri.path.contains('/technician')) {
          return null;
        }
        
        // If we are already on an Auth Page or Waiting Approval, don't force back to Splash
        if (isAuthPage || isWaitingApprovalPage) {
          return null;
        }
        return isSplashScreen ? null : '/splash';
      }

      // 1. Authenticated: Move away from Auth/Splash pages to Dashboard
      if (authState.status == AuthStatus.authenticated) {
        if (isAuthPage || isSplashScreen) {
          if (authState.user?.isApproved != true) {
            return '/waiting-approval';
          }
          return authState.user?.role == UserRole.syndic
              ? '/syndic/dashboard'
              : '/admin/dashboard';
        }

        // Handle unapproved redirection from any protected route
        if (authState.user?.isApproved != true && !isWaitingApprovalPage) {
          return '/waiting-approval';
        }

        // Handle approved user moving away from waiting screen
        if (authState.user?.isApproved == true && isWaitingApprovalPage) {
          return authState.user?.role == UserRole.syndic
              ? '/syndic/dashboard'
              : '/admin/dashboard';
        }

        // Role rules (same as the website): a screen the menu does not offer cannot be opened by a link either
        return mobileAccessRedirect(state.uri.path, authState.user);
      }

      // 2. Unauthenticated: Move away from protected pages to Onboarding
      if (authState.status == AuthStatus.unauthenticated) {
        if (!isAuthPage && !isSplashScreen) {
          return '/onboarding';
        }
        // If we were on Splash and auto-login failed, go to onboarding
        if (isSplashScreen && authState.isSplashDone) {
          return '/onboarding';
        }
      }

      // 3. Error State: Move to login if we are stuck on splash or a protected page
      // But stay on the login page if we are already there to show the error
      if (authState.status == AuthStatus.error) {
        if (isSplashScreen || !isAuthPage) {
          return '/login';
        }
      }

      // 4. OTP State: Move to OTP page if we are awaiting verification
      if (authState.status == AuthStatus.awaitingOtp) {
        if (!isOtpPage) {
          return '/otp';
        }
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => const OnboardingScreen(),
      ),
      GoRoute(path: '/login', builder: (context, state) => const LoginScreen()),
      GoRoute(path: mobileDisabledPath, builder: (context, state) => const MobileDisabledScreen()),
      GoRoute(
        path: '/otp',
        builder: (context, state) => const OtpScreen(),
      ),
      GoRoute(
        path: '/waiting-approval',
        builder: (context, state) => const WaitingApprovalScreen(),
      ),
      GoRoute(
        path: '/notifications',
        builder: (context, state) => const NotificationsScreen(),
      ),
      // Admin Shell
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return AdminLayout(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/admin/dashboard',
                builder: (context, state) => const AdminDashboard(),
                routes: [
                  GoRoute(
                    path: 'management',
                    builder: (context, state) => const ManagementScreen(),
                  ),
                  GoRoute(
                    path: 'reports',
                    builder: (context, state) => const ReportsScreen(),
                  ),
                  GoRoute(
                    path: 'maintenance',
                    builder: (context, state) => const MaintenancePlansScreen(),
                  ),
                  GoRoute(
                    path: 'completed',
                    builder: (context, state) => const CompletedMissionsScreen(isAdmin: true),
                  ),
                  GoRoute(
                    path: 'validation',
                    builder: (context, state) => const ReviewQueueScreen(),
                  ),
                  GoRoute(
                    path: 'emails',
                    builder: (context, state) => const EmailsScreen(),
                    routes: [
                      GoRoute(
                        path: ':id',
                        builder: (context, state) =>
                            EmailDetailScreen(emailId: int.parse(state.pathParameters['id']!)),
                      ),
                    ],
                  ),
                  GoRoute(path: 'contacts', builder: (context, state) => const ContactsScreen()),
                  GoRoute(path: 'team', builder: (context, state) => const TeamScreen()),
                  GoRoute(path: 'users', builder: (context, state) => const UsersScreen()),
                  GoRoute(path: 'push', builder: (context, state) => const PushNotificationsScreen()),
                  GoRoute(path: 'ai-settings', builder: (context, state) => const AiSettingsScreen()),
                  GoRoute(path: 'system', builder: (context, state) => const SystemStatsScreen()),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/admin/missions',
                builder: (context, state) =>
                    const MissionsScreen(isAdmin: true),
                routes: [
                  GoRoute(
                    path: 'details/:id',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) {
                      final id = state.pathParameters['id']!;
                      return MissionDetailsScreen(missionId: id);
                    },
                  ),
                  GoRoute(
                    path: 'create',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) => CreateMissionScreen(
                      mission: state.extra as Mission?,
                    ),
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/admin/interventions',
                builder: (context, state) =>
                    const InterventionsScreen(isAdmin: true),
                routes: [
                  GoRoute(
                    path: 'details/:id',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) {
                      final id = state.pathParameters['id']!;
                      return InterventionDetailsScreen(interventionId: id);
                    },
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/admin/profile',
                builder: (context, state) => const ProfileScreen(),
                routes: [
                  GoRoute(
                    path: 'edit',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) => const EditProfileScreen(),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
      // Syndic Shell
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return SyndicLayout(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/syndic/dashboard',
                builder: (context, state) => const SyndicDashboard(),
                routes: [
                  GoRoute(
                    path: 'completed',
                    builder: (context, state) => const CompletedMissionsScreen(isAdmin: false),
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/syndic/missions',
                builder: (context, state) =>
                    const MissionsScreen(isAdmin: false),
                routes: [
                  GoRoute(
                    path: 'create',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) => CreateMissionScreen(
                      mission: state.extra as Mission?,
                    ),
                  ),
                  GoRoute(
                    path: 'details/:id',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) {
                      final id = state.pathParameters['id']!;
                      return MissionDetailsScreen(missionId: id);
                    },
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/syndic/interventions',
                builder: (context, state) =>
                    const InterventionsScreen(isAdmin: false),
                routes: [
                  GoRoute(
                    path: 'details/:id',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) {
                      final id = state.pathParameters['id']!;
                      return InterventionDetailsScreen(interventionId: id);
                    },
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/syndic/profile',
                builder: (context, state) => const ProfileScreen(),
                routes: [
                  GoRoute(
                    path: 'edit',
                    parentNavigatorKey: _rootNavigatorKey,
                    builder: (context, state) => const EditProfileScreen(),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    ],
  );
});

/// A [Listenable] that notifies [GoRouter] when the [authStateProvider] changes.
class GoRouterRefreshListenable extends ChangeNotifier {
  GoRouterRefreshListenable(Ref ref) {
    _subscription = ref.listen(authStateProvider, (previous, next) {
      if (previous?.status != next.status || previous?.isSplashDone != next.isSplashDone) {
        notifyListeners();
      }
    });
    _accessSubscription = ref.listen(mobileAccessProvider, (previous, next) {
      if (previous?.disabled != next.disabled) notifyListeners();
    });
  }

  late final ProviderSubscription _subscription;
  late final ProviderSubscription _accessSubscription;

  @override
  void dispose() {
    _accessSubscription.close();
    _subscription.close();
    super.dispose();
  }
}
