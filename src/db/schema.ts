import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  activeSchoolId: text('active_school_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const schools = pgTable('schools', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  name: text('name').notNull().default('A Minha Escola'),
  whatsapp: text('whatsapp').notNull().default(''),
  dueDay: integer('due_day').notNull().default(5),
  lateFeeMode: text('late_fee_mode').notNull().default('none'),
  lateFeeValue: doublePrecision('late_fee_value').notNull().default(0),
  tpl: text('tpl').notNull().default(''),
  receiptSeqYear: integer('receipt_seq_year'),
  receiptSeqNum: integer('receipt_seq_num'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const schoolMembers = pgTable(
  'school_members',
  {
    id: serial('id').primaryKey(),
    schoolId: text('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
    memberUid: text('member_uid').notNull(),
    displayName: text('display_name').notNull().default('Membro da Equipa'),
    role: text('role').notNull().default('secretaria'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('school_members_school_uid_idx').on(table.schoolId, table.memberUid),
  ],
);

export const students = pgTable('students', {
  id: text('id').primaryKey(),
  schoolId: text('school_id')
    .notNull()
    .references(() => schools.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id').notNull(),
  name: text('name').notNull(),
  turma: text('turma').notNull().default('Geral'),
  guardian: text('guardian').notNull().default(''),
  whatsapp: text('whatsapp').notNull().default(''),
  fee: doublePrecision('fee').notNull().default(0),
  discountType: text('discount_type').notNull().default('none'),
  discountValue: doublePrecision('discount_value').notNull().default(0),
  scholarshipReason: text('scholarship_reason').notNull().default(''),
  active: boolean('active').notNull().default(true),
  enrolledDate: text('enrolled_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: text('id').primaryKey(),
  schoolId: text('school_id')
    .notNull()
    .references(() => schools.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id').notNull(),
  no: text('no').notNull(),
  studentId: text('student_id').notNull(),
  monthKey: text('month_key').notNull(),
  date: text('date').notNull(),
  amount: doublePrecision('amount').notNull(),
  baseFee: doublePrecision('base_fee').notNull().default(0),
  discountAmount: doublePrecision('discount_amount').notNull().default(0),
  lateFeeAmount: doublePrecision('late_fee_amount').notNull().default(0),
  method: text('method').notNull().default('Dinheiro'),
  note: text('note').notNull().default(''),
  hasProof: boolean('has_proof').notNull().default(false),
  snapName: text('snap_name').notNull().default(''),
  snapTurma: text('snap_turma').notNull().default(''),
  snapGuardian: text('snap_guardian').notNull().default(''),
  snapWhatsapp: text('snap_whatsapp').notNull().default(''),
  snapFee: doublePrecision('snap_fee').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reminders = pgTable('reminders', {
  id: text('id').primaryKey(),
  schoolId: text('school_id')
    .notNull()
    .references(() => schools.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id').notNull(),
  studentId: text('student_id').notNull(),
  studentName: text('student_name').notNull().default(''),
  guardian: text('guardian').notNull().default(''),
  phone: text('phone').notNull().default(''),
  monthKey: text('month_key').notNull(),
  sentDate: text('sent_date').notNull(),
  amountDue: doublePrecision('amount_due').notNull().default(0),
  channel: text('channel').notNull().default('whatsapp'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const ledgerEntries = pgTable('ledger_entries', {
  id: text('id').primaryKey(),
  schoolId: text('school_id')
    .notNull()
    .references(() => schools.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id').notNull(),
  kind: text('kind').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: doublePrecision('amount').notNull(),
  method: text('method').notNull().default('Dinheiro'),
  date: text('date').notNull(),
  monthKey: text('month_key').notNull(),
  studentId: text('student_id').notNull().default(''),
  studentName: text('student_name').notNull().default(''),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  ownedSchools: many(schools),
}));

export const schoolsRelations = relations(schools, ({ one, many }) => ({
  owner: one(users, {
    fields: [schools.ownerId],
    references: [users.uid],
  }),
  members: many(schoolMembers),
  students: many(students),
  payments: many(payments),
  reminders: many(reminders),
  ledgerEntries: many(ledgerEntries),
}));

export const schoolMembersRelations = relations(schoolMembers, ({ one }) => ({
  school: one(schools, {
    fields: [schoolMembers.schoolId],
    references: [schools.id],
  }),
}));

export const studentsRelations = relations(students, ({ one }) => ({
  school: one(schools, {
    fields: [students.schoolId],
    references: [schools.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  school: one(schools, {
    fields: [payments.schoolId],
    references: [schools.id],
  }),
}));

export const remindersRelations = relations(reminders, ({ one }) => ({
  school: one(schools, {
    fields: [reminders.schoolId],
    references: [schools.id],
  }),
}));

export const ledgerEntriesRelations = relations(ledgerEntries, ({ one }) => ({
  school: one(schools, {
    fields: [ledgerEntries.schoolId],
    references: [schools.id],
  }),
}));
