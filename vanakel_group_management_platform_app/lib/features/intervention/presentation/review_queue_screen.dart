import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/error/error_text.dart';
import '../../../core/providers/refresh_work_data.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/app_format.dart';
import '../../../core/utils/translation_helper.dart';
import '../../../l10n/app_localizations.dart';
import '../domain/intervention.dart';
import 'providers/intervention_filter_provider.dart';

/// "To validate": the admin's review queue. Every intervention a technician finished and sent with "Send to Admin"
/// (status Pending Validation), the one waiting longest first. Opening one shows the report to check, correct and
/// approve.
class ReviewQueueScreen extends ConsumerWidget {
  const ReviewQueueScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final queue = ref.watch(reviewQueueProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.toValidate)),
      body: queue.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text(errorWithMessage(context, e), style: const TextStyle(color: AppTheme.zinc400))),
        data: (items) => RefreshIndicator(
          onRefresh: () => ref.read(workDataRefresherProvider).pull(),
          child: items.isEmpty
              ? ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.all(32),
                  children: [
                    const SizedBox(height: 80),
                    const Icon(Icons.fact_check_outlined, size: 48, color: AppTheme.zinc500),
                    const SizedBox(height: 16),
                    Text(l10n.reviewQueueEmpty, textAlign: TextAlign.center, style: const TextStyle(color: AppTheme.zinc500)),
                  ],
                )
              : ListView.separated(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.all(16),
                  itemCount: items.length + 1,
                  separatorBuilder: (_, __) => const SizedBox(height: 10),
                  itemBuilder: (context, index) => index == 0
                      ? Text(l10n.reviewQueueHint, style: const TextStyle(color: AppTheme.zinc400, fontSize: 12))
                      : _ReviewTile(intervention: items[index - 1]),
                ),
        ),
      ),
    );
  }
}

class _ReviewTile extends StatelessWidget {
  final Intervention intervention;
  const _ReviewTile({required this.intervention});

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final i = intervention;
    final title = TranslationHelper.getLocalizedField(
      context: context, enValue: i.titleEn, frValue: i.titleFr, nlValue: i.titleNl, fallback: i.title,
    );
    final who = i.submittedByName ?? i.professionalName;
    final sent = i.submittedAt ?? i.updatedAt;

    return InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: () => context.push('/admin/interventions/details/${i.id}'),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: AppTheme.zinc950,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.amber.withValues(alpha: 0.45)),
        ),
        child: Row(
          children: [
            const Icon(Icons.hourglass_top_outlined, color: Colors.amber),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (i.reference != null)
                    Text(i.reference!, style: const TextStyle(color: AppTheme.brandGreen, fontSize: 11, fontWeight: FontWeight.w900)),
                  Text(title, maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 4),
                  Text(TranslationHelper.address(context, i.address), maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: const TextStyle(color: AppTheme.zinc400, fontSize: 12)),
                  if (who != null && who.isNotEmpty && sent != null) ...[
                    const SizedBox(height: 2),
                    Text(l10n.submittedByOn(who, AppFormat.dateTime(context, sent)),
                        style: const TextStyle(color: AppTheme.zinc500, fontSize: 12)),
                  ],
                ],
              ),
            ),
            const Icon(Icons.chevron_right, color: AppTheme.zinc500),
          ],
        ),
      ),
    );
  }
}
