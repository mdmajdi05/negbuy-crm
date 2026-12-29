import { randomUUID } from "node:crypto";
import { requirePgPool } from "../connections/postgres.ts";
import { Lead, type LeadSourceType } from "../../models/crm/lead.model.ts";
import { getActiveDatabaseForModule } from "../manager.ts";

export interface LeadAttributionTouch {
  sourceType?: string | null;
  websiteDomain?: string | null;
  formName?: string | null;
  landingPageUrl?: string | null;
  referrerUrl?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmTerm?: string | null;
  utmContent?: string | null;
  capturedAt?: string | Date;
}

export interface LeadRecord {
  id: string;
  name: string;
  firstName?: string | null;
  lastName?: string | null;
  email: string;
  phone?: string | null;
  company?: string | null;
  website?: string | null;
  country?: string | null;
  state?: string | null;
  city?: string | null;
  product?: string | null;
  partNumber?: string | null;
  quantity?: number | null;
  budget?: string | null;
  subject?: string | null;
  message?: string | null;
  customFields?: Record<string, unknown>;
  status: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  department: "SALES" | "PURCHASE";
  sourceType: LeadSourceType;
  websiteId?: string | null;
  websiteDomain?: string | null;
  websiteName?: string | null;
  formId?: string | null;
  formName?: string | null;
  integrationId?: string | null;
  submissionId?: string | null;
  landingPageUrl?: string | null;
  referrerUrl?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmTerm?: string | null;
  utmContent?: string | null;
  firstTouch?: LeadAttributionTouch | null;
  lastTouch?: LeadAttributionTouch | null;
  assignedTeamId?: string | null;
  assignedUserId?: string | null;
  followUpDate?: string | null;
  isDuplicate: boolean;
  duplicateOfId?: string | null;
  spamScore: number;
  riskMetadata?: Record<string, unknown>;
  notes: Array<{ id?: string; authorId?: string | null; authorName: string; text: string; createdAt: string }>;
  assignmentHistory: Array<{
    id?: string;
    assignedById?: string | null;
    assignedByName: string;
    previousTeamId?: string | null;
    previousUserId?: string | null;
    newTeamId?: string | null;
    newUserId?: string | null;
    newUserName?: string | null;
    reason?: string | null;
    createdAt: string;
  }>;
  statusHistory: Array<{
    id?: string;
    previousStatus?: string | null;
    newStatus: string;
    changedById?: string | null;
    changedByName: string;
    reason?: string | null;
    source: "manual" | "automation" | "integration";
    changedAt: string;
  }>;
  submittedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeadFilterInput {
  q?: string;
  status?: string;
  websiteId?: string;
  formId?: string;
  sourceType?: string;
  utmCampaign?: string;
  department?: string;
  assignedTeamId?: string;
  assignedUserId?: string;
  allowedTeamIds?: string[];
  onlyAssignedUserId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface ILeadsRepository {
  readonly engine: "mongodb" | "postgresql";
  create(input: Partial<LeadRecord> & { name: string; email: string }): Promise<LeadRecord>;
  findById(id: string): Promise<LeadRecord | null>;
  findRecentDuplicate(email: string, websiteId: string | null, since: Date): Promise<LeadRecord | null>;
  list(filter: LeadFilterInput): Promise<{ items: LeadRecord[]; total: number }>;
  update(id: string, patch: Partial<LeadRecord>): Promise<LeadRecord | null>;
  deleteById(id: string): Promise<boolean>;
  countAll(): Promise<number>;
  getAllRaw(limit?: number): Promise<LeadRecord[]>;
}

function mapMongoDoc(doc: Record<string, unknown>): LeadRecord {
  const iso = (v: unknown): string | null =>
    v instanceof Date ? v.toISOString() : typeof v === "string" ? v : null;
  return {
    id: String(doc._id ?? doc.id),
    name: String(doc.name ?? ""),
    firstName: (doc.firstName as string) ?? null,
    lastName: (doc.lastName as string) ?? null,
    email: String(doc.email ?? ""),
    phone: (doc.phone as string) ?? null,
    company: (doc.company as string) ?? null,
    website: (doc.website as string) ?? null,
    country: (doc.country as string) ?? null,
    state: (doc.state as string) ?? null,
    city: (doc.city as string) ?? null,
    product: (doc.product as string) ?? null,
    partNumber: (doc.partNumber as string) ?? null,
    quantity: doc.quantity !== null && doc.quantity !== undefined ? Number(doc.quantity) : null,
    budget: (doc.budget as string) ?? null,
    subject: (doc.subject as string) ?? null,
    message: (doc.message as string) ?? null,
    customFields: (doc.customFields as Record<string, unknown>) ?? {},
    status: String(doc.status ?? "NEW"),
    priority: (doc.priority as LeadRecord["priority"]) ?? "MEDIUM",
    department: (doc.department as LeadRecord["department"]) ?? "SALES",
    sourceType: (doc.sourceType as LeadSourceType) ?? "MANUAL",
    websiteId: (doc.websiteId as string) ?? null,
    websiteDomain: (doc.websiteDomain as string) ?? null,
    websiteName: (doc.websiteName as string) ?? null,
    formId: (doc.formId as string) ?? null,
    formName: (doc.formName as string) ?? null,
    integrationId: (doc.integrationId as string) ?? null,
    submissionId: (doc.submissionId as string) ?? null,
    landingPageUrl: (doc.landingPageUrl as string) ?? null,
    referrerUrl: (doc.referrerUrl as string) ?? null,
    utmSource: (doc.utmSource as string) ?? null,
    utmMedium: (doc.utmMedium as string) ?? null,
    utmCampaign: (doc.utmCampaign as string) ?? null,
    utmTerm: (doc.utmTerm as string) ?? null,
    utmContent: (doc.utmContent as string) ?? null,
    firstTouch: (doc.firstTouch as LeadAttributionTouch) ?? null,
    lastTouch: (doc.lastTouch as LeadAttributionTouch) ?? null,
    assignedTeamId: (doc.assignedTeamId as string) ?? null,
    assignedUserId: (doc.assignedUserId as string) ?? null,
    followUpDate: iso(doc.followUpDate),
    isDuplicate: Boolean(doc.isDuplicate),
    duplicateOfId: (doc.duplicateOfId as string) ?? null,
    spamScore: Number(doc.spamScore ?? 0),
    riskMetadata: (doc.riskMetadata as Record<string, unknown>) ?? {},
    notes: Array.isArray(doc.notes)
      ? doc.notes.map((n: Record<string, unknown>) => ({
          id: n._id ? String(n._id) : undefined,
          authorId: (n.authorId as string) ?? null,
          authorName: String(n.authorName ?? "User"),
          text: String(n.text ?? ""),
          createdAt: iso(n.createdAt) ?? new Date().toISOString(),
        }))
      : [],
    assignmentHistory: Array.isArray(doc.assignmentHistory)
      ? doc.assignmentHistory.map((h: Record<string, unknown>) => ({
          id: h._id ? String(h._id) : undefined,
          assignedById: (h.assignedById as string) ?? null,
          assignedByName: String(h.assignedByName ?? "System"),
          previousTeamId: (h.previousTeamId as string) ?? null,
          previousUserId: (h.previousUserId as string) ?? null,
          newTeamId: (h.newTeamId as string) ?? null,
          newUserId: (h.newUserId as string) ?? null,
          newUserName: (h.newUserName as string) ?? null,
          reason: (h.reason as string) ?? null,
          createdAt: iso(h.createdAt) ?? new Date().toISOString(),
        }))
      : [],
    statusHistory: Array.isArray(doc.statusHistory)
      ? doc.statusHistory.map((h: Record<string, unknown>) => ({
          id: h._id ? String(h._id) : undefined,
          previousStatus: (h.previousStatus as string) ?? null,
          newStatus: String(h.newStatus ?? ""),
          changedById: (h.changedById as string) ?? null,
          changedByName: String(h.changedByName ?? "System"),
          reason: (h.reason as string) ?? null,
          source: (h.source as "manual" | "automation" | "integration") ?? "manual",
          changedAt: iso(h.changedAt) ?? new Date().toISOString(),
        }))
      : [],
    submittedAt: iso(doc.submittedAt) ?? iso(doc.createdAt) ?? new Date().toISOString(),
    createdAt: iso(doc.createdAt) ?? new Date().toISOString(),
    updatedAt: iso(doc.updatedAt) ?? new Date().toISOString(),
  };
}

function mapPgRow(row: Record<string, unknown>): LeadRecord {
  const iso = (v: unknown): string | null =>
    v instanceof Date ? v.toISOString() : typeof v === "string" ? v : null;
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    firstName: (row.first_name as string) ?? null,
    lastName: (row.last_name as string) ?? null,
    email: String(row.email ?? ""),
    phone: (row.phone as string) ?? null,
    company: (row.company as string) ?? null,
    website: (row.website as string) ?? null,
    country: (row.country as string) ?? null,
    state: (row.state as string) ?? null,
    city: (row.city as string) ?? null,
    product: (row.product as string) ?? null,
    partNumber: (row.part_number as string) ?? null,
    quantity: row.quantity !== null && row.quantity !== undefined ? Number(row.quantity) : null,
    budget: (row.budget as string) ?? null,
    subject: (row.subject as string) ?? null,
    message: (row.message as string) ?? null,
    customFields: (row.custom_fields as Record<string, unknown>) ?? {},
    status: String(row.status ?? "NEW"),
    priority: (row.priority as LeadRecord["priority"]) ?? "MEDIUM",
    department: (row.department as LeadRecord["department"]) ?? "SALES",
    sourceType: (row.source_type as LeadSourceType) ?? "MANUAL",
    websiteId: (row.website_id as string) ?? null,
    websiteDomain: (row.website_domain as string) ?? null,
    websiteName: (row.website_name as string) ?? null,
    formId: (row.form_id as string) ?? null,
    formName: (row.form_name as string) ?? null,
    integrationId: (row.integration_id as string) ?? null,
    submissionId: (row.submission_id as string) ?? null,
    landingPageUrl: (row.landing_page_url as string) ?? null,
    referrerUrl: (row.referrer_url as string) ?? null,
    utmSource: (row.utm_source as string) ?? null,
    utmMedium: (row.utm_medium as string) ?? null,
    utmCampaign: (row.utm_campaign as string) ?? null,
    utmTerm: (row.utm_term as string) ?? null,
    utmContent: (row.utm_content as string) ?? null,
    firstTouch: (row.first_touch as LeadAttributionTouch) ?? null,
    lastTouch: (row.last_touch as LeadAttributionTouch) ?? null,
    assignedTeamId: (row.assigned_team_id as string) ?? null,
    assignedUserId: (row.assigned_user_id as string) ?? null,
    followUpDate: iso(row.follow_up_date),
    isDuplicate: Boolean(row.is_duplicate),
    duplicateOfId: (row.duplicate_of_id as string) ?? null,
    spamScore: Number(row.spam_score ?? 0),
    riskMetadata: (row.risk_metadata as Record<string, unknown>) ?? {},
    notes: Array.isArray(row.notes) ? (row.notes as LeadRecord["notes"]) : [],
    assignmentHistory: Array.isArray(row.assignment_history)
      ? (row.assignment_history as LeadRecord["assignmentHistory"])
      : [],
    statusHistory: Array.isArray(row.status_history)
      ? (row.status_history as LeadRecord["statusHistory"])
      : [],
    submittedAt: iso(row.submitted_at) ?? iso(row.created_at) ?? new Date().toISOString(),
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
    updatedAt: iso(row.updated_at) ?? new Date().toISOString(),
  };
}

export class MongoLeadsRepository implements ILeadsRepository {
  readonly engine = "mongodb" as const;

  async create(input: Partial<LeadRecord> & { name: string; email: string }): Promise<LeadRecord> {
    const id = input.id || `lead_${randomUUID()}`;
    const doc = await Lead.create({
      ...input,
      _id: id,
      email: input.email.toLowerCase().trim(),
      followUpDate: input.followUpDate ? new Date(input.followUpDate) : null,
      submittedAt: input.submittedAt ? new Date(input.submittedAt) : new Date(),
    });
    return mapMongoDoc(doc.toObject() as unknown as Record<string, unknown>);
  }

  async findById(id: string): Promise<LeadRecord | null> {
    const doc = await Lead.findById(id).lean();
    return doc ? mapMongoDoc(doc as unknown as Record<string, unknown>) : null;
  }

  async findRecentDuplicate(email: string, websiteId: string | null, since: Date): Promise<LeadRecord | null> {
    const query: Record<string, unknown> = {
      email: email.toLowerCase().trim(),
      createdAt: { $gte: since },
    };
    if (websiteId) query.websiteId = websiteId;
    const doc = await Lead.findOne(query).sort({ createdAt: -1 }).lean();
    return doc ? mapMongoDoc(doc as unknown as Record<string, unknown>) : null;
  }

  async list(filter: LeadFilterInput): Promise<{ items: LeadRecord[]; total: number }> {
    const query: Record<string, unknown> = {};
    if (filter.status) query.status = filter.status;
    if (filter.websiteId) query.websiteId = filter.websiteId;
    if (filter.formId) query.formId = filter.formId;
    if (filter.sourceType) query.sourceType = filter.sourceType;
    if (filter.utmCampaign) query.utmCampaign = filter.utmCampaign;
    if (filter.department) query.department = filter.department;
    if (filter.assignedTeamId) query.assignedTeamId = filter.assignedTeamId;
    if (filter.assignedUserId) query.assignedUserId = filter.assignedUserId;
    if (filter.onlyAssignedUserId) {
      query.assignedUserId = filter.onlyAssignedUserId;
    } else if (filter.allowedTeamIds) {
      query.$or = [
        { assignedTeamId: { $in: filter.allowedTeamIds } },
        ...(filter.assignedUserId ? [{ assignedUserId: filter.assignedUserId }] : []),
      ];
    }
    if (filter.from || filter.to) {
      const range: Record<string, Date> = {};
      if (filter.from) range.$gte = new Date(filter.from);
      if (filter.to) range.$lte = new Date(filter.to);
      query.createdAt = range;
    }
    if (filter.q) {
      const rx = new RegExp(filter.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$and = [
        {
          $or: [
            { name: rx },
            { email: rx },
            { company: rx },
            { product: rx },
            { partNumber: rx },
            { websiteDomain: rx },
          ],
        },
      ];
    }
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 25));
    const [docs, total] = await Promise.all([
      Lead.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Lead.countDocuments(query),
    ]);
    return {
      items: docs.map((d) => mapMongoDoc(d as unknown as Record<string, unknown>)),
      total,
    };
  }

  async update(id: string, patch: Partial<LeadRecord>): Promise<LeadRecord | null> {
    const updateDoc: Record<string, unknown> = { ...patch };
    delete updateDoc.id;
    if ("followUpDate" in updateDoc) {
      updateDoc.followUpDate = updateDoc.followUpDate ? new Date(String(updateDoc.followUpDate)) : null;
    }
    const doc = await Lead.findByIdAndUpdate(id, { $set: updateDoc }, { returnDocument: "after" }).lean();
    return doc ? mapMongoDoc(doc as unknown as Record<string, unknown>) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    const res = await Lead.findByIdAndDelete(id);
    return Boolean(res);
  }

  async countAll(): Promise<number> {
    return Lead.countDocuments();
  }

  async getAllRaw(limit = 50000): Promise<LeadRecord[]> {
    const docs = await Lead.find({}).sort({ createdAt: -1 }).limit(limit).lean();
    return docs.map((d) => mapMongoDoc(d as unknown as Record<string, unknown>));
  }
}

export class PostgresLeadsRepository implements ILeadsRepository {
  readonly engine = "postgresql" as const;

  async create(input: Partial<LeadRecord> & { name: string; email: string }): Promise<LeadRecord> {
    const pool = requirePgPool();
    const id = input.id || `lead_${randomUUID()}`;
    const { rows } = await pool.query(
      `INSERT INTO crm_leads (
        id, name, first_name, last_name, email, phone, company, website, country, state, city,
        product, part_number, quantity, budget, subject, message, custom_fields, status, priority,
        department, source_type, website_id, website_domain, website_name, form_id, form_name,
        integration_id, submission_id, landing_page_url, referrer_url, utm_source, utm_medium,
        utm_campaign, utm_term, utm_content, first_touch, last_touch, assigned_team_id,
        assigned_user_id, follow_up_date, is_duplicate, duplicate_of_id, spam_score,
        risk_metadata, notes, assignment_history, status_history, submitted_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
        $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,
        $40,$41,$42,$43,$44,$45,$46,$47,$48,$49
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING *`,
      [
        id, input.name, input.firstName ?? null, input.lastName ?? null, input.email.toLowerCase().trim(),
        input.phone ?? null, input.company ?? null, input.website ?? null, input.country ?? null,
        input.state ?? null, input.city ?? null, input.product ?? null, input.partNumber ?? null,
        input.quantity ?? null, input.budget ?? null, input.subject ?? null, input.message ?? null,
        JSON.stringify(input.customFields ?? {}), input.status ?? "NEW", input.priority ?? "MEDIUM",
        input.department ?? "SALES", input.sourceType ?? "MANUAL", input.websiteId ?? null,
        input.websiteDomain ?? null, input.websiteName ?? null, input.formId ?? null, input.formName ?? null,
        input.integrationId ?? null, input.submissionId ?? null, input.landingPageUrl ?? null,
        input.referrerUrl ?? null, input.utmSource ?? null, input.utmMedium ?? null,
        input.utmCampaign ?? null, input.utmTerm ?? null, input.utmContent ?? null,
        input.firstTouch ? JSON.stringify(input.firstTouch) : null,
        input.lastTouch ? JSON.stringify(input.lastTouch) : null,
        input.assignedTeamId ?? null, input.assignedUserId ?? null,
        input.followUpDate ? new Date(input.followUpDate) : null,
        Boolean(input.isDuplicate), input.duplicateOfId ?? null, Number(input.spamScore ?? 0),
        JSON.stringify(input.riskMetadata ?? {}),
        JSON.stringify(input.notes ?? []),
        JSON.stringify(input.assignmentHistory ?? []),
        JSON.stringify(input.statusHistory ?? []),
        input.submittedAt ? new Date(input.submittedAt) : new Date(),
      ],
    );
    if (!rows[0]) {
      const existing = await this.findById(id);
      if (existing) return existing;
      throw new Error("Failed to insert lead in PostgreSQL");
    }
    return mapPgRow(rows[0]);
  }

  async findById(id: string): Promise<LeadRecord | null> {
    const pool = requirePgPool();
    const { rows } = await pool.query("SELECT * FROM crm_leads WHERE id=$1", [id]);
    return rows[0] ? mapPgRow(rows[0]) : null;
  }

  async findRecentDuplicate(email: string, websiteId: string | null, since: Date): Promise<LeadRecord | null> {
    const pool = requirePgPool();
    const { rows } = await pool.query(
      `SELECT * FROM crm_leads
       WHERE lower(email)=$1 AND ($2::text IS NULL OR website_id=$2) AND created_at >= $3
       ORDER BY created_at DESC LIMIT 1`,
      [email.toLowerCase().trim(), websiteId, since],
    );
    return rows[0] ? mapPgRow(rows[0]) : null;
  }

  async list(filter: LeadFilterInput): Promise<{ items: LeadRecord[]; total: number }> {
    const pool = requirePgPool();
    const clauses: string[] = [];
    const params: unknown[] = [];
    const add = (cond: string, val: unknown) => {
      params.push(val);
      clauses.push(cond.replace("?", `$${params.length}`));
    };
    if (filter.status) add("status = ?", filter.status);
    if (filter.websiteId) add("website_id = ?", filter.websiteId);
    if (filter.formId) add("form_id = ?", filter.formId);
    if (filter.sourceType) add("source_type = ?", filter.sourceType);
    if (filter.utmCampaign) add("utm_campaign = ?", filter.utmCampaign);
    if (filter.department) add("department = ?", filter.department);
    if (filter.assignedTeamId) add("assigned_team_id = ?", filter.assignedTeamId);
    if (filter.onlyAssignedUserId) add("assigned_user_id = ?", filter.onlyAssignedUserId);
    else if (filter.assignedUserId) add("assigned_user_id = ?", filter.assignedUserId);
    else if (filter.allowedTeamIds) {
      add("assigned_team_id = ANY(?::text[])", filter.allowedTeamIds);
    }
    if (filter.from) add("created_at >= ?", new Date(filter.from));
    if (filter.to) add("created_at <= ?", new Date(filter.to));
    if (filter.q) {
      params.push(`%${filter.q}%`);
      const idx = params.length;
      clauses.push(
        `(name ILIKE $${idx} OR email ILIKE $${idx} OR coalesce(company,'') ILIKE $${idx} OR coalesce(product,'') ILIKE $${idx} OR coalesce(part_number,'') ILIKE $${idx})`,
      );
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 25));
    const countRes = await pool.query(`SELECT count(*)::int AS total FROM crm_leads ${where}`, params);
    params.push(limit, (page - 1) * limit);
    const { rows } = await pool.query(
      `SELECT * FROM crm_leads ${where} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows.map(mapPgRow), total: Number(countRes.rows[0]?.total ?? 0) };
  }

  async update(id: string, patch: Partial<LeadRecord>): Promise<LeadRecord | null> {
    const pool = requirePgPool();
    const mapping: Array<[keyof LeadRecord, string, boolean]> = [
      ["name", "name", false],
      ["phone", "phone", false],
      ["company", "company", false],
      ["status", "status", false],
      ["priority", "priority", false],
      ["department", "department", false],
      ["assignedTeamId", "assigned_team_id", false],
      ["assignedUserId", "assigned_user_id", false],
      ["followUpDate", "follow_up_date", false],
      ["notes", "notes", true],
      ["assignmentHistory", "assignment_history", true],
      ["statusHistory", "status_history", true],
    ];
    const sets: string[] = ["updated_at = now()"];
    const params: unknown[] = [];
    for (const [k, col, isJson] of mapping) {
      if (k in patch) {
        let val: unknown = patch[k];
        if (k === "followUpDate") val = val ? new Date(String(val)) : null;
        if (isJson) val = JSON.stringify(val ?? []);
        params.push(val);
        sets.push(`${col} = $${params.length}`);
      }
    }
    params.push(id);
    const { rows } = await pool.query(
      `UPDATE crm_leads SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params,
    );
    return rows[0] ? mapPgRow(rows[0]) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    const pool = requirePgPool();
    const { rowCount } = await pool.query("DELETE FROM crm_leads WHERE id=$1", [id]);
    return Boolean(rowCount);
  }

  async countAll(): Promise<number> {
    const pool = requirePgPool();
    const { rows } = await pool.query("SELECT count(*)::int AS total FROM crm_leads");
    return Number(rows[0]?.total ?? 0);
  }

  async getAllRaw(limit = 50000): Promise<LeadRecord[]> {
    const pool = requirePgPool();
    const { rows } = await pool.query("SELECT * FROM crm_leads ORDER BY created_at DESC LIMIT $1", [limit]);
    return rows.map(mapPgRow);
  }
}

export const mongoLeadsRepo = new MongoLeadsRepository();
export const postgresLeadsRepo = new PostgresLeadsRepository();

export async function getLeadsRepository(): Promise<ILeadsRepository> {
  const activeDb = await getActiveDatabaseForModule("leads");
  return activeDb === "postgresql" ? postgresLeadsRepo : mongoLeadsRepo;
}
