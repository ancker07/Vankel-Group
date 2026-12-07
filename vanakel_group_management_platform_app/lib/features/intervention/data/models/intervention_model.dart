import '../../domain/intervention.dart';
import '../../domain/document.dart';

class InterventionModel extends Intervention {
  const InterventionModel({
    required super.id,
    required super.title,
    super.titleEn,
    super.titleFr,
    super.titleNl,
    required super.description,
    super.descriptionEn,
    super.descriptionFr,
    super.descriptionNl,
    required super.status,
    required super.scheduledDate,
    required super.address,
    super.buildingId,
    super.buildingSyndicId,
    super.city,
    super.syndicId,
    super.proId,
    super.syndicName,
    super.extractedSyndicName,
    super.professionalName,
    super.assignedToAdmin,
    super.onSiteContactName,
    super.onSiteContactPhone,
    super.onSiteContactEmail,
    super.fallbackContactPhone,
    super.fallbackContactEmail,
    super.adminFeedback,
    super.urgency,
    super.sector,
    super.category,
    super.delayReason,
    super.delayDetails,
    super.delayedRescheduleDate,
    super.completedAt,
    super.updatedAt,
    super.createdAt,
    super.submittedAt,
    super.submittedByName,
    super.interventionNumber,
    super.isMaintenance = false,
    super.documents = const [],
    super.reference,
    super.approvedAt,
    super.approvedByName,
  });

  factory InterventionModel.fromJson(Map<String, dynamic> json) {
    // Building info — may come as nested object or flat fields
    final building = json['building'] as Map<String, dynamic>?;
    final buildingAddress = building?['address'] as String? ??
        json['address'] as String? ??
        '';
    final buildingCity = building?['city'] as String? ?? json['city'] as String?;

    // Syndic info
    final syndic = json['syndic'] as Map<String, dynamic>?;
    final syndicName = _firstNonEmpty(syndic, ['company_name', 'companyName', 'name', 'contact_person', 'email']);

    // Professional info
    final professional = json['professional'] as Map<String, dynamic>?;
    // Professionals are staff users: their person name comes first
    final proName = _firstNonEmpty(professional, ['name', 'company_name', 'companyName', 'email']);

    return InterventionModel(
      id: json['id'].toString(),
      title: json['title'] as String? ?? '',
      titleEn: json['title_en'] as String?,
      titleFr: json['title_fr'] as String?,
      titleNl: json['title_nl'] as String?,
      description: json['description'] as String? ?? '',
      descriptionEn: json['description_en'] as String?,
      descriptionFr: json['description_fr'] as String?,
      descriptionNl: json['description_nl'] as String?,
      status: _parseStatus(json['status'] as String?),
      // Backend uses 'scheduled_date', not 'scheduled_at'
      scheduledDate: json['scheduled_date'] != null
          ? DateTime.tryParse(json['scheduled_date'] as String) ?? DateTime.now()
          : json['scheduled_at'] != null
              ? DateTime.tryParse(json['scheduled_at'] as String) ?? DateTime.now()
              : DateTime.now(),
      address: buildingAddress,
      city: buildingCity,
      buildingId: json['building_id']?.toString(),
      buildingSyndicId: building?['syndic_id']?.toString(),
      syndicId: json['syndic_id']?.toString(),
      proId: json['pro_id']?.toString(),
      syndicName: syndicName,
      extractedSyndicName: json['extracted_syndic_name'] as String?,
      professionalName: proName,
      assignedToAdmin: json['assigned_to_admin'] == true,
      onSiteContactName: json['on_site_contact_name'] as String?,
      onSiteContactPhone: json['on_site_contact_phone'] as String?,
      onSiteContactEmail: json['on_site_contact_email'] as String?,
      fallbackContactPhone: (json['contact_fallback'] is Map) ? json['contact_fallback']['phone'] as String? : null,
      fallbackContactEmail: (json['contact_fallback'] is Map) ? json['contact_fallback']['email'] as String? : null,
      adminFeedback: json['admin_feedback'] as String?,
      urgency: json['urgency'] as String?,
      sector: json['sector'] as String?,
      category: json['category'] as String?,
      delayReason: json['delay_reason'] as String?,
      delayDetails: json['delay_details'] as String?,
      delayedRescheduleDate: json['delayed_reschedule_date'] != null
          ? DateTime.tryParse(json['delayed_reschedule_date'] as String)
          : null,
      submittedAt: json['submitted_at'] != null ? DateTime.tryParse(json['submitted_at'].toString())?.toLocal() : null,
      submittedByName: (json['submitter'] is Map) ? (json['submitter']['name'] as String?) : null,
      completedAt: json['completed_at'] != null
          ? DateTime.tryParse(json['completed_at'] as String)
          : null,
      updatedAt: json['updated_at'] != null ? DateTime.tryParse(json['updated_at'].toString())?.toLocal() : null,
      createdAt: json['created_at'] != null ? DateTime.tryParse(json['created_at'].toString())?.toLocal() : null,
      interventionNumber: (json['intervention_number'] ?? json['interventionNumber'])?.toString(),
      isMaintenance: json['is_maintenance_occurrence'] == true || json['isMaintenance'] == true,
      reference: (json['reference'] as String?)?.trim().isEmpty ?? true ? null : (json['reference'] as String).trim(),
      approvedAt: json['approved_at'] != null ? DateTime.tryParse(json['approved_at'].toString())?.toLocal() : null,
      approvedByName: (json['approver'] is Map) ? (json['approver']['name'] as String?) : null,
      documents: (json['documents'] as List<dynamic>?)
              ?.map(
                (doc) => Document(
                  id: doc['id'].toString(),
                  fileName: doc['file_name'] as String? ?? 'Unknown',
                  filePath: doc['file_path'] as String? ?? '',
                  fileType:
                      doc['file_type'] as String? ?? 'application/octet-stream',
                  createdAt: doc['created_at'] != null
                      ? DateTime.tryParse(doc['created_at'] as String)
                      : null,
                  caption: (doc['caption'] as String?)?.trim().isEmpty ?? true ? null : (doc['caption'] as String).trim(),
                ),
              )
              .toList() ??
          [],
    );
  }

  /// First non-blank string value among [keys] of [map] (null if none).
  static String? _firstNonEmpty(Map<String, dynamic>? map, List<String> keys) {
    if (map == null) return null;
    for (final k in keys) {
      final v = map[k];
      if (v != null && v.toString().trim().isNotEmpty) return v.toString().trim();
    }
    return null;
  }

  static InterventionStatus _parseStatus(String? status) {
    switch (status?.toUpperCase()) {
      case 'PENDING':
        return InterventionStatus.pending;
      case 'DELAYED':
        return InterventionStatus.delayed;
      case 'PENDING_VALIDATION':
        return InterventionStatus.pendingValidation;
      case 'COMPLETED':
        return InterventionStatus.completed;
      // Legacy fallbacks
      case 'SCHEDULED':
      case 'IN_PROGRESS':
        return InterventionStatus.pending;
      default:
        return InterventionStatus.pending;
    }
  }

  Intervention toEntity() => this;
}
