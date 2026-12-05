import 'package:flutter_test/flutter_test.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/data/models/intervention_model.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/domain/intervention.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/domain/intervention_filter.dart';

/// The Ongoing list: an intervention created right now is on top, and the search finds it by more than its title.

Intervention _i(int id, {String? created, String scheduled = '2026-01-01T10:00:00Z', Map<String, dynamic> extra = const {}}) =>
    InterventionModel.fromJson({
      'id': id, 'title': 'Task $id', 'description': 'd', 'status': 'PENDING', 'urgency': 'LOW',
      'scheduled_date': scheduled,
      if (created != null) 'created_at': created,
      ...extra,
    }).toEntity();

List<String> _ids(List<Intervention> l) => [for (final i in l) i.id];

void main() {
  test('the creation date is read from the server', () {
    expect(_i(1, created: '2026-11-09T08:00:00Z').createdAt, DateTime.utc(2026, 11, 9, 8).toLocal());
  });

  test('newest first: the one created last is on top, whatever its scheduled date', () {
    final list = [
      _i(1, created: '2026-11-01T08:00:00Z', scheduled: '2026-12-30T10:00:00Z'),
      _i(3, created: '2026-11-09T08:00:00Z', scheduled: '2026-01-05T10:00:00Z'), // just created, scheduled early
      _i(2, created: '2026-11-05T08:00:00Z', scheduled: '2026-06-01T10:00:00Z'),
    ];
    InterventionSort.newest.apply(list);
    expect(_ids(list), ['3', '2', '1']);
  });

  test('without a creation date (or the same one), the higher id is the newer', () {
    final list = [_i(4), _i(10), _i(7, created: '2026-11-09T08:00:00Z')];
    InterventionSort.newest.apply(list);
    expect(_ids(list), ['7', '10', '4']); // the dated one first, then by id (10 > 4, numerically)
  });

  test('the scheduled-date orders', () {
    List<Intervention> list() => [
          _i(1, scheduled: '2026-03-01T10:00:00Z'),
          _i(2, scheduled: '2026-01-01T10:00:00Z'),
          _i(3, scheduled: '2026-02-01T10:00:00Z'),
        ];
    final latest = list();
    InterventionSort.scheduledLatest.apply(latest);
    expect(_ids(latest), ['1', '3', '2']);
    final soonest = list();
    InterventionSort.scheduledSoonest.apply(soonest);
    expect(_ids(soonest), ['2', '3', '1']);
  });

  test('newest first is the default, and choosing an order is not a filter to clear', () {
    const filter = InterventionFilter();
    expect(filter.sort, InterventionSort.newest);
    final sorted = filter.copyWith(sort: InterventionSort.scheduledSoonest);
    expect(sorted.isActive, isFalse);
    expect(sorted.copyWith(searchQuery: 'x').sort, InterventionSort.scheduledSoonest, reason: 'other filters keep the order');
  });

  test('"New" badge for less than a day', () {
    final now = DateTime.utc(2026, 11, 9, 12);
    expect(isNewIntervention(_i(1, created: '2026-11-09T08:00:00Z'), now: now), isTrue);
    expect(isNewIntervention(_i(1, created: '2026-11-07T08:00:00Z'), now: now), isFalse);
    expect(isNewIntervention(_i(1), now: now), isFalse);
  });

  test('search finds the address, the reference, the syndic and the translated title', () {
    final i = _i(1, extra: {
      'title_nl': 'Lekkende kraan',
      'intervention_number': 'INT-2026-0042',
      'building': {'address': 'Rue de la Loi 16', 'city': 'Bruxelles'},
      'extracted_syndic_name': 'Syndic Dupont',
    });
    bool finds(String q) => InterventionFilter(searchQuery: q).matches(i);
    expect(finds('rue de la loi'), isTrue);
    expect(finds('bruxelles'), isTrue);
    expect(finds('0042'), isTrue);
    expect(finds('dupont'), isTrue);
    expect(finds('kraan'), isTrue);
    expect(finds('  task 1 '), isTrue, reason: 'spaces around the query are ignored');
    expect(finds('nothing like this'), isFalse);
  });
}
