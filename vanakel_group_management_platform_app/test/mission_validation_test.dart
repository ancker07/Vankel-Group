import 'package:flutter_test/flutter_test.dart';
import 'package:vanakel_group_management_platform_app/core/router/mobile_access.dart';
import 'package:vanakel_group_management_platform_app/core/services/report_photos.dart';
import 'package:vanakel_group_management_platform_app/features/auth/data/models/user_model.dart';
import 'package:vanakel_group_management_platform_app/features/auth/domain/entities/user.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/data/models/intervention_model.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/domain/document.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/domain/intervention.dart';
import 'package:vanakel_group_management_platform_app/features/intervention/presentation/providers/intervention_list_provider.dart';

User _user(String role, List<String> permissions) => UserModel.fromJson({
      'id': 1,
      'name': 'Test',
      'email': 'test@test.be',
      'role': role,
      'portal': 'admin',
      'status': 'APPROVED',
      'permissions': permissions,
    }).toEntity();

Intervention _intervention({List<Document> documents = const [], DateTime? createdAt}) => Intervention(
      id: '5',
      title: 'Fuite',
      description: 'Fuite sous l’évier',
      status: InterventionStatus.pending,
      scheduledDate: DateTime(2026, 12, 4),
      address: 'Rue de la Loi 1',
      documents: documents,
      createdAt: createdAt,
    );

void main() {
  test('the status the server sends is understood, including Pending validation', () {
    expect(InterventionStatus.fromApi('PENDING_VALIDATION'), InterventionStatus.pendingValidation);
    expect(InterventionStatus.fromApi('completed'), InterventionStatus.completed);
    expect(InterventionStatus.fromApi('something else'), isNull);
    expect(InterventionStatus.pendingValidation.apiValue, 'PENDING_VALIDATION');
  });

  test('the intervention carries the reference, the approver and the photo captions', () {
    final i = InterventionModel.fromJson({
      'id': 9,
      'title': 'Fuite',
      'description': 'x',
      'status': 'PENDING_VALIDATION',
      'scheduled_date': '2026-12-04T08:00:00Z',
      'reference': 'AO-3008',
      'approved_at': '2026-12-05T10:00:00Z',
      'approver': {'id': 2, 'name': 'Admin Vanakel'},
      'documents': [
        {'id': 3, 'file_name': 'a.jpg', 'file_path': 'documents/a.jpg', 'file_type': 'image/jpeg', 'caption': 'Avant'},
      ],
    });
    expect(i.status, InterventionStatus.pendingValidation);
    expect(i.isPendingValidation, isTrue);
    expect(i.reference, 'AO-3008');
    expect(i.approvedByName, 'Admin Vanakel');
    expect(i.approvedAt, isNotNull);
    expect(i.documents.single.caption, 'Avant');
  });

  test('a technician sending finished work in shows it waiting for validation, not done', () {
    final now = DateTime(2026, 12, 8, 10);
    final sent = withSavedFields(_intervention(), {'save_mode': 'SUBMIT', 'status': 'COMPLETED'}, now);
    expect(sent.status, InterventionStatus.pendingValidation);
    expect(sent.completedAt, isNull);
    expect(sent.submittedAt, now);

    // a delay sent in stays a delay
    final delayed = withSavedFields(_intervention(), {'save_mode': 'SUBMIT', 'status': 'DELAYED'}, now);
    expect(delayed.status, InterventionStatus.delayed);

    // the admin keeping it in the queue with corrections
    final kept = withSavedFields(sent, {'save_mode': 'NONE', 'status': 'PENDING_VALIDATION'}, now);
    expect(kept.status, InterventionStatus.pendingValidation);
  });

  test('only an admin who may review work sees the queue "To validate"', () {
    final admin = _user('ADMIN', ['interventions.view', 'interventions.update', 'interventions.reopen']);
    final technician = _user('PROFESSIONAL', ['interventions.view', 'interventions.update']);
    expect(admin.seesReviewQueue, isTrue);
    expect(technician.seesReviewQueue, isFalse);
    expect(mobileAccessRedirect('/admin/dashboard/validation', admin), isNull);
    expect(mobileAccessRedirect('/admin/dashboard/validation', technician), '/admin/dashboard');
  });

  test('the report photos are the ones taken for the work, not the pictures of the original request', () {
    final created = DateTime(2026, 12, 1, 9);
    Document doc(String id, String type, DateTime? at) =>
        Document(id: id, fileName: '$id.jpg', filePath: 'documents/$id', fileType: type, createdAt: at);
    final i = _intervention(createdAt: created, documents: [
      doc('request', 'image/jpeg', created.add(const Duration(seconds: 1))), // copied from the e-mail
      doc('site', 'image/jpeg', created.add(const Duration(days: 2))),
      doc('plan', 'application/pdf', created.add(const Duration(days: 2))),
      doc('unknown-date', 'image/png', null),
    ]);
    expect(reportPhotoDocuments(i).map((d) => d.id), ['site', 'unknown-date']);
  });
}
