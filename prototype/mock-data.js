/* MOCK DATA — fictional people and identifiers created for the design prototype.
   Nothing here came from a DICOM transmission, a PACS or a database. Names are invented.
   "Today" is fixed so screenshots are reproducible. */
window.MOCK = (function () {
  const TODAY = '2026-12-02';
  const users = [
    { id: 'u1', name: 'Asha Menon', username: 'amenon', role: 'ADMIN', enabled: true, lastLogin: '2026-12-02T08:12:00Z' },
    { id: 'u2', name: 'Vikram Rao', username: 'vrao', role: 'TECHNICIAN', enabled: true, lastLogin: '2026-12-02T08:40:00Z' },
    { id: 'u3', name: 'Dr. Meera Iyer', username: 'miyer', role: 'RADIOLOGIST', enabled: true, lastLogin: '2026-12-02T09:05:00Z' },
    { id: 'u4', name: 'Dr. Arjun Shah', username: 'ashah', role: 'REFERRING_DOCTOR', enabled: true, lastLogin: '2026-12-01T16:22:00Z' },
    { id: 'u5', name: 'Dr. Kavya Nair', username: 'knair', role: 'REFERRING_DOCTOR', enabled: true, lastLogin: '2026-11-30T11:10:00Z' },
    { id: 'u6', name: 'Rohan Das', username: 'rdas', role: 'TECHNICIAN', enabled: false, lastLogin: '2026-10-14T07:55:00Z' }
  ];
  const patients = [
    { id: 'p1', family: 'KUMAR', given: 'Ravi', idv: 'NH10025', issuer: 'IMAGEFLOW-DEMO', dob: '1981-03-14', sex: 'M' },
    { id: 'p2', family: 'SHARMA', given: 'Priya', idv: 'NH10031', issuer: 'IMAGEFLOW-DEMO', dob: '1990-07-22', sex: 'F' },
    { id: 'p3', family: 'FERNANDES', given: 'Anita', idv: 'NH10044', issuer: 'IMAGEFLOW-DEMO', dob: '1967-11-02', sex: 'F' },
    { id: 'p4', family: 'REDDY', given: 'Sanjay', idv: 'NH10052', issuer: 'IMAGEFLOW-DEMO', dob: '1958-01-30', sex: 'M' },
    { id: 'p5', family: 'KHAN', given: 'Imran', idv: 'NH10068', issuer: 'IMAGEFLOW-DEMO', dob: '1975-05-09', sex: 'M' },
    { id: 'p6', family: 'PILLAI', given: 'Lakshmi', idv: 'NH10071', issuer: 'IMAGEFLOW-DEMO', dob: '2001-09-18', sex: 'F' },
    { id: 'p7', family: 'SINGH', given: 'Harpreet', idv: 'NH10083', issuer: 'IMAGEFLOW-DEMO', dob: '1984-12-25', sex: 'M' },
    { id: 'p8', family: 'BOSE', given: 'Ritika', idv: 'NH10090', issuer: 'IMAGEFLOW-DEMO', dob: '1995-02-11', sex: 'F' }
  ];
  const orders = [
    { id: 'o1', no: 'ORD-5001', acc: 'ACC-5001', pid: 'p1', exam: 'CT Chest', mod: 'CT', req: 'u4', status: 'IMAGES_AVAILABLE', created: '2026-12-02T08:30:00Z' },
    { id: 'o2', no: 'ORD-5002', acc: 'ACC-5002', pid: 'p2', exam: 'MR Brain', mod: 'MR', req: 'u4', status: 'REPORTED', created: '2026-12-01T10:05:00Z' },
    { id: 'o3', no: 'ORD-5003', acc: 'ACC-5003', pid: 'p3', exam: 'DX Chest', mod: 'DX', req: 'u4', status: 'SCHEDULED', created: '2026-12-02T09:10:00Z' },
    { id: 'o4', no: 'ORD-5004', acc: 'ACC-5004', pid: 'p4', exam: 'CT Chest', mod: 'CT', req: 'u4', status: 'IN_PROGRESS', created: '2026-12-02T09:25:00Z' },
    { id: 'o5', no: 'ORD-5005', acc: 'ACC-5005', pid: 'p5', exam: 'CT Chest', mod: 'CT', req: 'u5', status: 'SCHEDULED', created: '2026-12-02T09:40:00Z' },
    { id: 'o6', no: 'ORD-5006', acc: 'ACC-5006', pid: 'p6', exam: 'MR Brain', mod: 'MR', req: 'u4', status: 'IMAGES_AVAILABLE', created: '2026-12-01T14:00:00Z' },
    { id: 'o7', no: 'ORD-5007', acc: 'ACC-5007', pid: 'p7', exam: 'DX Chest', mod: 'DX', req: 'u5', status: 'CANCELLED', created: '2026-11-29T12:00:00Z' },
    { id: 'o8', no: 'ORD-5008', acc: 'ACC-5008', pid: 'p8', exam: 'CT Chest', mod: 'CT', req: 'u4', status: 'SCHEDULED', created: '2026-12-02T10:02:00Z' }
  ];
  /* Studies: a deliberately varied set of workflow states for design review. */
  const studies = [
    { id: 's1', uid: '2.25.31487162389012345678901234567890121', desc: 'CT Chest', mod: 'CT', date: '2026-12-02', oid: 'o1', pid: 'p1',
      identity: 'MATCHED', identityReason: null, completeness: 'COMPLETE', expected: 64, transmitted: 64, received: 64, report: 'DRAFT',
      dicom: { pidv: 'NH10025', issuer: 'IMAGEFLOW-DEMO', acc: 'ACC-5001', name: 'KUMAR^RAVI', dob: '19810314', sex: 'M' },
      series: [{ n: 1, mod: 'CT', desc: 'Axial 5mm (synthetic)', exp: 64, rec: 64 }], lastRx: '2026-12-02T09:02:10Z', flags: [] },
    { id: 's2', uid: '2.25.90871236548712093847561029384756102', desc: 'MR Brain', mod: 'MR', date: '2026-12-01', oid: 'o2', pid: 'p2',
      identity: 'MATCHED', completeness: 'COMPLETE', expected: 20, transmitted: 20, received: 20, report: 'FINAL',
      dicom: { pidv: 'NH10031', issuer: 'IMAGEFLOW-DEMO', acc: 'ACC-5002', name: 'SHARMA^PRIYA', dob: '19900722', sex: 'F' },
      series: [{ n: 1, mod: 'MR', desc: 'T2 axial (synthetic)', exp: 20, rec: 20 }], lastRx: '2026-12-01T10:40:00Z', flags: [] },
    { id: 's3', uid: '2.25.11223344556677889900112233445566778', desc: 'CT Chest', mod: 'CT', date: '2026-12-02', oid: 'o4', pid: 'p4',
      identity: 'MATCHED', completeness: 'RECEIVING', expected: 64, transmitted: null, received: 41, report: null,
      dicom: { pidv: 'NH10052', issuer: 'IMAGEFLOW-DEMO', acc: 'ACC-5004', name: 'REDDY^SANJAY', dob: '19580130', sex: 'M' },
      series: [{ n: 1, mod: 'CT', desc: 'Axial 5mm (synthetic)', exp: 64, rec: 41 }], lastRx: '2026-12-02T09:31:44Z', flags: [] },
    { id: 's4', uid: '2.25.55667788990011223344556677889900112', desc: 'CT Chest', mod: 'CT', date: '2026-12-02', oid: null, pid: null,
      identity: 'UNMATCHED', identityReason: 'MISSING_ISSUER', completeness: 'COMPLETE', expected: 64, transmitted: 64, received: 64, report: null,
      dicom: { pidv: 'NH10090', issuer: '', acc: 'ACC-5008', name: 'BOSE^RITIKA', dob: '19950211', sex: 'F' },
      series: [{ n: 1, mod: 'CT', desc: 'Axial 5mm (synthetic)', exp: 64, rec: 64 }], lastRx: '2026-12-02T08:58:00Z', flags: [],
      candidates: { patient: 'p8', orders: ['o8'] } },
    { id: 's5', uid: '2.25.66778899001122334455667788990011223', desc: 'MR Brain', mod: 'MR', date: '2026-12-02', oid: null, pid: null,
      identity: 'CONFLICT', identityReason: 'DEMOGRAPHIC_MISMATCH', completeness: 'COMPLETE', expected: 20, transmitted: 20, received: 20, report: null,
      dicom: { pidv: 'NH10071', issuer: 'IMAGEFLOW-DEMO', acc: 'ACC-5006', name: 'PILLAI^LATHA', dob: '20010918', sex: 'F' },
      series: [{ n: 1, mod: 'MR', desc: 'T2 axial (synthetic)', exp: 20, rec: 20 }], lastRx: '2026-12-02T07:45:00Z', flags: [],
      candidates: { patient: 'p6', orders: ['o6'] } },
    { id: 's6', uid: '2.25.77889900112233445566778899001122334', desc: 'CT Chest', mod: 'CT', date: '2026-12-02', oid: null, pid: null,
      identity: 'UNMATCHED', identityReason: 'UNKNOWN_PATIENT', completeness: 'INCOMPLETE', completenessReason: 'TRANSMISSION_FAILED', expected: 64, transmitted: 20, received: 20, report: null,
      dicom: { pidv: 'NH19999', issuer: 'IMAGEFLOW-DEMO', acc: 'ACC-5099', name: 'TEST^SCENARIO', dob: '19700101', sex: 'O' },
      series: [{ n: 1, mod: 'CT', desc: 'Axial 5mm (synthetic)', exp: 64, rec: 20 }], lastRx: '2026-12-02T06:20:00Z', flags: [], candidates: { patient: null, orders: [] } },
    { id: 's7', uid: '2.25.88990011223344556677889900112233445', desc: 'DX Chest', mod: 'DX', date: '2026-12-02', oid: null, pid: null,
      identity: 'MATCHED', completeness: 'AWAITING_VERIFICATION', expected: null, transmitted: null, received: 1, report: null, noManifest: true,
      dicom: { pidv: 'NH10044', issuer: 'IMAGEFLOW-DEMO', acc: 'ACC-5003', name: 'FERNANDES^ANITA', dob: '19671102', sex: 'F' },
      series: [{ n: 1, mod: 'DX', desc: 'PA (synthetic)', exp: null, rec: 1 }], lastRx: '2026-12-02T09:50:00Z', flags: [] },
    { id: 's8', uid: '2.25.99001122334455667788990011223344556', desc: 'MR Brain', mod: 'MR', date: '2026-12-01', oid: 'o6', pid: 'p6',
      identity: 'MATCHED', completeness: 'COMPLETE', expected: 20, transmitted: 20, received: 20, report: null,
      dicom: { pidv: 'NH10071', issuer: 'IMAGEFLOW-DEMO', acc: 'ACC-5006', name: 'PILLAI^LAKSHMI', dob: '20010918', sex: 'F' },
      series: [{ n: 1, mod: 'MR', desc: 'T2 axial (synthetic)', exp: 20, rec: 20 }], lastRx: '2026-12-01T14:40:00Z', flags: [] }
  ];
  // s7 matched to o3 would make it MATCHED; for the demo it is linked to patient p3/order o3.
  studies[6].oid = 'o3'; studies[6].pid = 'p3';
  const reports = {
    s1: { status: 'DRAFT', author: 'u3', findings: 'Demonstration text only. Synthetic phantom volume, 64 axial slices.\nNo clinical interpretation is made.', impression: '', updated: '2026-12-02T09:20:00Z' },
    s2: { status: 'FINAL', author: 'u3', finalizedAt: '2026-12-01T12:05:00Z',
      findings: 'Demonstration text only. Synthetic MR phantom, 20 axial slices.\nGeometry and windowing display as expected for the test pattern.',
      impression: 'Demonstration report for workflow testing. Not a clinical diagnosis.' }
  };
  const activity = [
    { t: '2026-12-02T09:50:00Z', kind: 'warn', text: 'DX Chest · ACC-5003 awaiting verification (no manifest)', who: 'System' },
    { t: '2026-12-02T09:31:00Z', kind: 'acc', text: 'CT Chest · ACC-5004 receiving (41 of 64)', who: 'System' },
    { t: '2026-12-02T09:20:00Z', kind: 'acc', text: 'Draft report saved · ACC-5001', who: 'Dr. Meera Iyer' },
    { t: '2026-12-02T09:02:00Z', kind: 'ok', text: 'CT Chest · ACC-5001 complete and linked to NH10025', who: 'System' },
    { t: '2026-12-02T08:58:00Z', kind: 'bad', text: 'Study with missing issuer sent to reconciliation', who: 'System' },
    { t: '2026-12-02T07:45:00Z', kind: 'bad', text: 'Demographic conflict on ACC-5006 (name differs)', who: 'System' },
    { t: '2026-12-02T06:20:00Z', kind: 'bad', text: 'Transmission incomplete: 20 of 64 received', who: 'System' }
  ];
  const audit = [
    { t: '2026-12-02T09:20:11Z', actor: 'miyer', role: 'RADIOLOGIST', action: 'REPORT_CREATED', obj: 'Report · ACC-5001', outcome: 'SUCCESS' },
    { t: '2026-12-02T09:12:40Z', actor: 'miyer', role: 'RADIOLOGIST', action: 'STUDY_VIEWED', obj: 'Study · ACC-5001', outcome: 'SUCCESS' },
    { t: '2026-12-02T09:03:02Z', actor: 'ashah', role: 'REFERRING_DOCTOR', action: 'ACCESS_DENIED', obj: 'Study · ACC-5005', outcome: 'DENIED', reason: 'NOT_OWN_ORDER' },
    { t: '2026-12-02T09:02:10Z', actor: 'system', role: '—', action: 'IDENTITY_DECISION', obj: 'Study · ACC-5001', outcome: 'SUCCESS', reason: 'MATCHED' },
    { t: '2026-12-02T08:58:00Z', actor: 'system', role: '—', action: 'IDENTITY_DECISION', obj: 'Study · 2.25.5566…', outcome: 'SUCCESS', reason: 'MISSING_ISSUER' },
    { t: '2026-12-02T08:57:12Z', actor: 'simulator', role: 'SERVICE', action: 'MANIFEST_RECEIVED', obj: 'Transmission · job 0193…', outcome: 'SUCCESS' },
    { t: '2026-12-02T08:30:05Z', actor: 'ashah', role: 'REFERRING_DOCTOR', action: 'ORDER_CREATED', obj: 'Order · ORD-5001', outcome: 'SUCCESS' },
    { t: '2026-12-02T08:12:00Z', actor: 'amenon', role: 'ADMIN', action: 'LOGIN_SUCCESS', obj: 'User · amenon', outcome: 'SUCCESS' }
  ];
  return { TODAY, users, patients, orders, studies, reports, activity, audit };
})();
