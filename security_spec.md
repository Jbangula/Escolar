# Security Specification — Gestão de Propinas

## 1. Data Invariants
1. Every document under `/schools/{schoolId}/...` belongs strictly to that school; access requires verified Google sign-in AND school ownership (`school.ownerId == request.auth.uid`) or active membership in `/schools/{schoolId}/members/{uid}`.
2. Roles are strictly `direcao` (school owner / full access), `secretaria` (students + reminders + read payments/ledger), and `tesouraria` (payments + ledger + reminders + read students). Users cannot self-assign or elevate roles.
3. No base64 images or unbounded arrays are stored in Firestore documents; receipt proofs and school logos stay locally in browser storage/IndexedDB-safe cache.
4. `createdAt` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on update. `ownerId` and `schoolId` are immutable after creation.
5. Every `allow list` enforces `isSchoolMember(schoolId)` or `resource.data.ownerId == request.auth.uid` server-side.
6. Global default-deny safety net `match /{document=**} { allow read, write: if false; }`.

## 2. The "Dirty Dozen" Attack Payloads (All MUST return PERMISSION_DENIED)
1. **Unauthenticated read** of `/schools/school1/students`.
2. **Cross-school read** by signed-in user `bob` trying to read `/schools/aliceSchool/students/s1`.
3. **Unverified email write** where `request.auth.token.email_verified == false` attempting to create a student.
4. **Role self-escalation**: `secretaria` user trying to update their own `/schools/s1/members/uid` doc to `role: 'direcao'`.
5. **Shadow field injection**: creating a student with extra ghost field `isAdmin: true`.
6. **ID poisoning**: creating `/schools/s1/students/<1500 chars>` failing `isValidId()`.
7. **Owner spoofing**: creating a payment with `ownerId: 'victimUid'` instead of `request.auth.uid`.
8. **Invalid amount type/range**: creating a payment with `amount: -5000` or `amount: "10000"`.
9. **Secretaria creating payment**: `secretaria` member attempting `create` on `/schools/s1/payments/p1`.
10. **Tesouraria modifying student fee**: `tesouraria` member attempting `update` on `/schools/s1/students/st1`.
11. **Timestamp forgery**: creating a ledger entry with client `createdAt` not matching `request.time`.
12. **Blanket query scraping**: calling `list` on `/schools` without filtering by `ownerId == request.auth.uid`.
