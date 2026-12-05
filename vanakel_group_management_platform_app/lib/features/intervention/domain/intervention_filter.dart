import '../domain/intervention.dart';

/// The order of the Ongoing list. Newest first by default: an intervention created right now is at the top.
enum InterventionSort {
  newest,
  scheduledLatest,
  scheduledSoonest;

  /// Sorts [list] in place.
  void apply(List<Intervention> list) {
    switch (this) {
      case InterventionSort.newest:
        list.sort((a, b) {
          final byCreation = _compareNullable(b.createdAt, a.createdAt);
          // same moment (or no date from the server): the higher id was created later
          return byCreation != 0 ? byCreation : _compareIds(b.id, a.id);
        });
      case InterventionSort.scheduledLatest:
        list.sort((a, b) => b.scheduledDate.compareTo(a.scheduledDate));
      case InterventionSort.scheduledSoonest:
        list.sort((a, b) => a.scheduledDate.compareTo(b.scheduledDate));
    }
  }

  static int _compareNullable(DateTime? a, DateTime? b) {
    if (a == null && b == null) return 0;
    if (a == null) return -1; // without a date: after the ones with one
    if (b == null) return 1;
    return a.compareTo(b);
  }

  static int _compareIds(String a, String b) {
    final x = int.tryParse(a), y = int.tryParse(b);
    if (x != null && y != null) return x.compareTo(y);
    return a.compareTo(b);
  }
}

/// Created less than a day ago: shown with a "New" badge.
bool isNewIntervention(Intervention i, {DateTime? now}) {
  final created = i.createdAt;
  if (created == null) return false;
  return (now ?? DateTime.now()).difference(created) < const Duration(hours: 24);
}

class InterventionFilter {
  final String searchQuery;
  final String? sectorId;
  final String? urgency;
  final String? buildingId;
  final DateTime? scheduledDate;
  final InterventionStatus? status;
  final InterventionSort sort;

  const InterventionFilter({
    this.sort = InterventionSort.newest,
    this.searchQuery = '',
    this.sectorId,
    this.urgency,
    this.buildingId,
    this.scheduledDate,
    this.status,
  });

  InterventionFilter copyWith({
    String? searchQuery,
    String? sectorId,
    String? urgency,
    String? buildingId,
    DateTime? scheduledDate,
    InterventionStatus? status,
    InterventionSort? sort,
    bool clearSector = false,
    bool clearUrgency = false,
    bool clearBuilding = false,
    bool clearDate = false,
    bool clearStatus = false,
  }) {
    return InterventionFilter(
      searchQuery: searchQuery ?? this.searchQuery,
      sectorId: clearSector ? null : (sectorId ?? this.sectorId),
      urgency: clearUrgency ? null : (urgency ?? this.urgency),
      buildingId: clearBuilding ? null : (buildingId ?? this.buildingId),
      scheduledDate: clearDate ? null : (scheduledDate ?? this.scheduledDate),
      status: clearStatus ? null : (status ?? this.status),
      sort: sort ?? this.sort,
    );
  }

  /// The filters set with the chips and the search box. The status is chosen with the tabs (All / Ongoing /
  /// Delayed / Completed), so it is not counted here.
  bool get isActive =>
      searchQuery.isNotEmpty ||
      sectorId != null ||
      urgency != null ||
      buildingId != null ||
      scheduledDate != null;

  /// Like the website: the selected status tab (null = All, every status) and all the other filters.
  bool matches(Intervention i) {
    if (status != null && i.status != status) return false;
    return matchesIgnoringStatus(i);
  }

  /// Everything except the status: what the counts on the status tabs are based on.
  bool matchesIgnoringStatus(Intervention i) {
    // Search query match
    if (searchQuery.isNotEmpty) {
      // the title and description in every language, the address, the reference, the syndic and the professional
      final query = searchQuery.trim().toLowerCase();
      final fields = [
        i.title, i.titleEn, i.titleFr, i.titleNl,
        i.description, i.descriptionEn, i.descriptionFr, i.descriptionNl,
        i.address, i.city, i.interventionNumber, i.syndicName, i.extractedSyndicName, i.professionalName,
      ];
      if (query.isNotEmpty && !fields.any((f) => f != null && f.toLowerCase().contains(query))) return false;
    }

    // Sector match
    if (sectorId != null && i.sector != sectorId) return false;

    // Urgency match
    if (urgency != null && i.urgency != urgency) return false;

    // Building match
    if (buildingId != null && i.buildingId != buildingId) return false;

    // Date match
    if (scheduledDate != null) {
      final filterDateStr = "${scheduledDate!.year}-${scheduledDate!.month}-${scheduledDate!.day}";
      final interventionDate = i.scheduledDate;
      final interventionDateStr = "${interventionDate.year}-${interventionDate.month}-${interventionDate.day}";
      if (filterDateStr != interventionDateStr) return false;
    }

    return true;
  }
}
