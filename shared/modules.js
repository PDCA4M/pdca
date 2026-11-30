// Single source of truth for business modules, shared by the API (validation,
// permissions) and the web app (menus, tables, forms).
//
// A module is a permission unit (roles grant view/create/edit/delete/approve per
// module). Each module holds collections; each collection is a list of records
// with the fields below. Field types: text, textarea, number, money, date,
// select, ref, email, bool, lines.
//
// `customer: true` on a collection means customer logins can see it, limited to
// records whose customer_id is their own customer account.

const o = (...vals) => vals.map((v) => ({ value: v, label: v.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) }));
const owner = { name: 'owner_id', label: 'Owner', type: 'ref', ref: 'users', list: true };
const customer = { name: 'customer_id', label: 'Customer', type: 'ref', ref: 'customers', list: true };
const due = (label = 'Due', done = ['done', 'closed', 'completed']) => ({ name: 'due_date', label, type: 'date', list: true, overdueUnless: done });
const notes = { name: 'notes', label: 'Notes', type: 'textarea' };
const lineCols = [
  { name: 'description', label: 'Description' },
  { name: 'sac', label: 'SAC/HSN' },
  { name: 'qty', label: 'Qty', type: 'number' },
  { name: 'rate', label: 'Rate', type: 'number' },
];

export const PERMS = ['view', 'create', 'edit', 'delete', 'approve'];

export const modules = {
  crm: {
    label: 'CRM',
    collections: {
      leads: {
        title: 'Leads', singular: 'Lead',
        fields: [
          { name: 'name', label: 'Contact name', required: true, list: true },
          { name: 'company', label: 'Company', list: true },
          { name: 'mobile', label: 'Mobile', list: true },
          { name: 'email', label: 'Email', type: 'email' },
          { name: 'service_type', label: 'Service', list: true },
          { name: 'source', label: 'Source', type: 'select', options: o('website', 'referral', 'whatsapp', 'call', 'expo', 'social_media', 'other'), filter: true },
          { name: 'stage', label: 'Stage', type: 'select', options: o('new', 'contacted', 'qualified', 'proposal_sent', 'negotiation', 'won', 'lost'), list: true, filter: true, default: 'new' },
          { name: 'value', label: 'Value', type: 'money', list: true },
          owner, notes,
        ],
      },
      customers: {
        title: 'Customers', singular: 'Customer',
        fields: [
          { name: 'name', label: 'Company / name', required: true, list: true },
          { name: 'contact_person', label: 'Contact person', list: true },
          { name: 'mobile', label: 'Mobile', list: true },
          { name: 'email', label: 'Email', type: 'email' },
          { name: 'gstin', label: 'GSTIN' },
          { name: 'fssai_no', label: 'FSSAI No.', list: true },
          { name: 'address', label: 'Address', type: 'textarea' },
          { name: 'city', label: 'City', list: true },
          { name: 'state', label: 'State' },
          { name: 'status', label: 'Status', type: 'select', options: o('active', 'inactive'), list: true, filter: true, default: 'active' },
          owner,
        ],
      },
      requests: {
        title: 'Service requests', singular: 'Service request', customer: true,
        fields: [
          customer,
          { name: 'service_type', label: 'Service', required: true, list: true },
          { name: 'description', label: 'Description', type: 'textarea' },
          { name: 'samples', label: 'Samples', type: 'lines', columns: [
            { name: 'sample', label: 'Sample' }, { name: 'batch', label: 'Batch' }, { name: 'qty', label: 'Qty' }, { name: 'tests', label: 'Tests' }] },
          { name: 'priority', label: 'Priority', type: 'select', options: o('low', 'medium', 'high', 'urgent'), list: true, filter: true, default: 'medium' },
          { name: 'status', label: 'Status', type: 'select', options: o('new', 'contacted', 'in_progress', 'converted', 'closed'), list: true, filter: true, default: 'new', staffOnly: true },
          owner,
        ],
      },
      quotations: {
        title: 'Quotations', singular: 'Quotation', customer: true, approvable: true,
        fields: [
          { name: 'number', label: 'Quote no.', list: true, auto: 'QT' },
          customer,
          { name: 'template_id', label: 'Template', type: 'ref', ref: 'templates' },
          { name: 'date', label: 'Date', type: 'date', list: true },
          { name: 'valid_until', label: 'Valid until', type: 'date' },
          { name: 'scope', label: 'Scope of work', type: 'textarea' },
          { name: 'items', label: 'Items', type: 'lines', columns: lineCols },
          { name: 'discount', label: 'Discount %', type: 'number' },
          { name: 'tax_rate', label: 'GST %', type: 'number', default: 18 },
          { name: 'supply_type', label: 'Supply', type: 'select', options: o('intra_state', 'inter_state'), default: 'intra_state' },
          { name: 'total', label: 'Total', type: 'money', list: true, computed: true },
          { name: 'status', label: 'Status', type: 'select', options: o('draft', 'sent', 'accepted', 'rejected'), list: true, filter: true, default: 'draft' },
          { name: 'terms', label: 'Terms', type: 'textarea' },
        ],
      },
      invoices: {
        title: 'Invoices', singular: 'Invoice', customer: true, approvable: true,
        fields: [
          { name: 'number', label: 'Invoice no.', list: true, auto: 'INV' },
          customer,
          { name: 'quotation_id', label: 'From quotation', type: 'ref', ref: 'quotations' },
          { name: 'template_id', label: 'Template', type: 'ref', ref: 'templates' },
          { name: 'date', label: 'Date', type: 'date', list: true },
          due('Due', ['paid']),
          { name: 'items', label: 'Items', type: 'lines', columns: lineCols },
          { name: 'discount', label: 'Discount %', type: 'number' },
          { name: 'tax_rate', label: 'GST %', type: 'number', default: 18 },
          { name: 'supply_type', label: 'Supply', type: 'select', options: o('intra_state', 'inter_state'), default: 'intra_state' },
          { name: 'total', label: 'Total', type: 'money', list: true, computed: true },
          { name: 'status', label: 'Status', type: 'select', options: o('pending', 'paid', 'overdue', 'cancelled'), list: true, filter: true, default: 'pending' },
          { name: 'terms', label: 'Terms', type: 'textarea' },
        ],
      },
      jobs: {
        title: 'Jobs', singular: 'Job',
        fields: [
          { name: 'number', label: 'Job no.', list: true, auto: 'JOB' },
          customer,
          { name: 'service', label: 'Service', required: true, list: true },
          { name: 'quotation_id', label: 'Quotation', type: 'ref', ref: 'quotations' },
          { name: 'start_date', label: 'Start', type: 'date', list: true },
          due('Due', ['completed', 'cancelled']),
          { name: 'status', label: 'Status', type: 'select', options: o('open', 'in_progress', 'on_hold', 'completed', 'cancelled'), list: true, filter: true, default: 'open' },
          { name: 'team', label: 'Team / allocation', type: 'lines', columns: [{ name: 'member', label: 'Team member' }, { name: 'responsibility', label: 'Responsibility' }] },
          owner, notes,
        ],
      },
      cashflow: {
        title: 'Cash flow', singular: 'Cash entry',
        fields: [
          { name: 'date', label: 'Date', type: 'date', required: true, list: true },
          { name: 'type', label: 'Type', type: 'select', options: o('inflow', 'outflow'), required: true, list: true, filter: true },
          { name: 'category', label: 'Category', type: 'select', options: o('advance', 'invoice_payment', 'expense', 'vendor_payment', 'salary', 'other'), list: true, filter: true },
          customer,
          { name: 'invoice_id', label: 'Invoice', type: 'ref', ref: 'invoices' },
          { name: 'amount', label: 'Amount', type: 'money', required: true, list: true },
          { name: 'mode', label: 'Mode', type: 'select', options: o('online', 'cash', 'cheque', 'upi'), list: true },
          { name: 'reference', label: 'Reference' },
        ],
      },
    },
  },

  regulatory: {
    label: 'Regulatory',
    collections: {
      acts: {
        title: 'Acts, rules & regulations', singular: 'Regulation',
        fields: [
          { name: 'authority', label: 'Authority', required: true, list: true },
          { name: 'act', label: 'Act', list: true },
          { name: 'act_url', label: 'Act link' },
          { name: 'rules', label: 'Rules', list: true },
          { name: 'rules_url', label: 'Rules link' },
          { name: 'regulations', label: 'Regulations', list: true },
          { name: 'regulations_url', label: 'Regulations link' },
          { name: 'checklist', label: 'Compliance checklist', type: 'lines', columns: [{ name: 'item', label: 'Requirement' }, { name: 'document', label: 'Document / evidence' }] },
        ],
      },
      licences: {
        title: 'Licences', singular: 'Licence',
        fields: [
          customer,
          { name: 'licence_type', label: 'Type', type: 'select', required: true, list: true, filter: true, options: [
            { value: 'fssai_central', label: 'FSSAI Central' }, { value: 'fssai_state', label: 'FSSAI State' },
            { value: 'fssai_registration', label: 'FSSAI Registration' }, ...o('trade', 'export_apeda', 'bis', 'organic', 'halal', 'legal_metrology', 'other')] },
          { name: 'number', label: 'Number', list: true },
          { name: 'issued_on', label: 'Issued', type: 'date' },
          { name: 'expires_on', label: 'Expires', type: 'date', list: true, warnDays: 60 },
          { name: 'status', label: 'Status', type: 'select', options: o('applied', 'active', 'renewal_due', 'expired', 'cancelled'), list: true, filter: true, default: 'active' },
          owner, notes,
        ],
      },
      compliance: {
        title: 'Compliance calendar', singular: 'Compliance item',
        fields: [
          { name: 'title', label: 'Obligation', required: true, list: true },
          { name: 'regulation', label: 'Regulation', list: true },
          customer, due(),
          { name: 'recurrence', label: 'Repeats', type: 'select', options: o('none', 'monthly', 'quarterly', 'half_yearly', 'yearly'), list: true, default: 'none' },
          { name: 'status', label: 'Status', type: 'select', options: o('pending', 'in_progress', 'done', 'missed'), list: true, filter: true, default: 'pending' },
          owner, notes,
        ],
      },
      label_reviews: {
        title: 'Label reviews', singular: 'Label review', approvable: true,
        fields: [
          { name: 'product', label: 'Product', required: true, list: true },
          customer,
          { name: 'category', label: 'FSSAI food category' },
          { name: 'checks', label: 'Checks', type: 'lines', columns: [{ name: 'item', label: 'Requirement' }, { name: 'result', label: 'OK / Not OK' }, { name: 'remark', label: 'Remark' }] },
          { name: 'status', label: 'Status', type: 'select', options: o('pending', 'changes_needed', 'approved'), list: true, filter: true, default: 'pending' },
          owner,
        ],
      },
      inspections: {
        title: 'Regulatory inspections', singular: 'Inspection',
        fields: [
          { name: 'authority', label: 'Authority', required: true, list: true },
          customer,
          { name: 'date', label: 'Date', type: 'date', list: true },
          { name: 'outcome', label: 'Outcome', type: 'select', options: o('satisfactory', 'improvement_notice', 'sample_drawn', 'penalty', 'other'), list: true, filter: true },
          { name: 'observations', label: 'Observations', type: 'textarea' },
          owner,
        ],
      },
    },
  },

  quality: {
    label: 'Quality',
    collections: {
      nonconformances: {
        title: 'Non-conformances', singular: 'Non-conformance',
        fields: [
          { name: 'ref', label: 'Ref', list: true, auto: 'NC' },
          { name: 'title', label: 'Title', required: true, list: true },
          { name: 'description', label: 'Description', type: 'textarea' },
          { name: 'source', label: 'Source', type: 'select', options: o('internal_audit', 'customer_complaint', 'supplier', 'inspection', 'qc_result', 'production', 'other'), list: true, filter: true },
          { name: 'severity', label: 'Severity', type: 'select', options: o('minor', 'major', 'critical'), list: true, filter: true, default: 'minor' },
          { name: 'status', label: 'Status', type: 'select', options: o('open', 'investigating', 'capa', 'closed'), list: true, filter: true, default: 'open' },
          { name: 'root_cause', label: 'Root cause (5-Why / fishbone)', type: 'textarea' },
          owner,
        ],
      },
      capas: {
        title: 'CAPA', singular: 'CAPA action', approvable: true,
        fields: [
          { name: 'nc_id', label: 'Non-conformance', type: 'ref', ref: 'nonconformances', list: true },
          { name: 'action_type', label: 'Type', type: 'select', options: o('corrective', 'preventive'), list: true, filter: true, default: 'corrective' },
          { name: 'description', label: 'Action', type: 'textarea', required: true, list: true },
          owner, due('Due', ['done', 'verified']),
          { name: 'status', label: 'Status', type: 'select', options: o('open', 'done', 'verified'), list: true, filter: true, default: 'open' },
          { name: 'effectiveness', label: 'Effectiveness check', type: 'textarea' },
        ],
      },
      complaints: {
        title: 'Customer complaints', singular: 'Complaint', customer: true,
        fields: [
          customer,
          { name: 'subject', label: 'Subject', required: true, list: true },
          { name: 'product', label: 'Product / batch', list: true },
          { name: 'details', label: 'Details', type: 'textarea' },
          { name: 'status', label: 'Status', type: 'select', options: o('received', 'investigating', 'resolved', 'closed'), list: true, filter: true, default: 'received', staffOnly: true },
          { name: 'response', label: 'Our response', type: 'textarea', staffOnly: true },
        ],
      },
      audits: {
        title: 'Audits', singular: 'Audit',
        fields: [
          { name: 'title', label: 'Title', required: true, list: true },
          { name: 'audit_type', label: 'Type', type: 'select', options: o('internal', 'supplier', 'customer', 'certification'), list: true, filter: true },
          { name: 'standard', label: 'Standard', type: 'select', options: o('fssai_schedule_4', 'fssc_22000', 'iso_22000', 'brcgs', 'haccp', 'iso_9001', 'other'), list: true },
          { name: 'scheduled_on', label: 'Scheduled', type: 'date', list: true },
          { name: 'checklist', label: 'Checklist', type: 'lines', columns: [{ name: 'item', label: 'Clause / item' }, { name: 'result', label: 'C / NC / NA' }, { name: 'remark', label: 'Remark' }] },
          { name: 'score', label: 'Score %', type: 'number', list: true },
          { name: 'status', label: 'Status', type: 'select', options: o('planned', 'in_progress', 'completed', 'cancelled'), list: true, filter: true, default: 'planned' },
          owner,
        ],
      },
      trainings: {
        title: 'Training & skill matrix', singular: 'Training',
        fields: [
          { name: 'title', label: 'Topic', required: true, list: true },
          { name: 'plan', label: 'Plan', type: 'select', options: o('annual', 'monthly', 'induction', 'refresher'), list: true, filter: true },
          { name: 'date', label: 'Date', type: 'date', list: true },
          { name: 'trainer', label: 'Trainer', list: true },
          { name: 'attendees', label: 'Attendees & skill level', type: 'lines', columns: [{ name: 'name', label: 'Employee' }, { name: 'skill', label: 'Skill' }, { name: 'level', label: 'Level (1-4)' }, { name: 'score', label: 'Score' }] },
          { name: 'status', label: 'Status', type: 'select', options: o('planned', 'completed', 'cancelled'), list: true, filter: true, default: 'planned' },
          { name: 'effectiveness', label: 'Effectiveness', type: 'textarea' },
        ],
      },
      reviews: {
        title: 'Management reviews (MRM)', singular: 'Review meeting',
        fields: [
          { name: 'title', label: 'Meeting', required: true, list: true },
          { name: 'review_type', label: 'Type', type: 'select', options: o('internal_mrm', 'external_mrm', 'auditor_meeting', 'haccp_team'), list: true, filter: true },
          { name: 'date', label: 'Date', type: 'date', list: true },
          { name: 'attendees', label: 'Attendees' },
          { name: 'minutes', label: 'Minutes', type: 'textarea' },
          { name: 'actions', label: 'Action points', type: 'lines', columns: [{ name: 'action', label: 'Action' }, { name: 'owner', label: 'Owner' }, { name: 'due', label: 'Due' }, { name: 'status', label: 'Status' }] },
        ],
      },
      documents: {
        title: 'SOPs & documents', singular: 'Document', approvable: true,
        fields: [
          { name: 'code', label: 'Doc code', list: true },
          { name: 'title', label: 'Title', required: true, list: true },
          { name: 'doc_type', label: 'Type', type: 'select', options: o('sop', 'policy', 'work_instruction', 'format', 'manual', 'haccp_plan'), list: true, filter: true },
          { name: 'version', label: 'Version', list: true },
          { name: 'effective_on', label: 'Effective', type: 'date' },
          { name: 'review_on', label: 'Next review', type: 'date', list: true, warnDays: 30 },
          { name: 'status', label: 'Status', type: 'select', options: o('draft', 'in_review', 'approved', 'obsolete'), list: true, filter: true, default: 'draft' },
          { name: 'content', label: 'Content', type: 'textarea' },
          owner,
        ],
      },
    },
  },

  production: {
    label: 'Production',
    collections: {
      products: {
        title: 'Products & recipes', singular: 'Product',
        fields: [
          { name: 'code', label: 'Code', list: true },
          { name: 'name', label: 'Name', required: true, list: true },
          { name: 'category', label: 'Category', list: true },
          { name: 'shelf_life_days', label: 'Shelf life (days)', type: 'number', list: true },
          { name: 'bom', label: 'Recipe / BOM', type: 'lines', columns: [{ name: 'item', label: 'Ingredient / item' }, { name: 'qty', label: 'Qty', type: 'number' }, { name: 'uom', label: 'UOM' }] },
          { name: 'ccps', label: 'Critical control points', type: 'textarea' },
        ],
      },
      orders: {
        title: 'Production orders', singular: 'Production order', approvable: true,
        fields: [
          { name: 'number', label: 'Order no.', list: true, auto: 'PO' },
          { name: 'product_id', label: 'Product', type: 'ref', ref: 'products', required: true, list: true },
          { name: 'planned_qty', label: 'Planned qty', type: 'number', list: true },
          { name: 'uom', label: 'UOM' },
          { name: 'planned_on', label: 'Planned date', type: 'date', list: true },
          { name: 'status', label: 'Status', type: 'select', options: o('planned', 'released', 'in_progress', 'completed', 'cancelled'), list: true, filter: true, default: 'planned' },
          owner,
        ],
      },
      batches: {
        title: 'Batches', singular: 'Batch',
        fields: [
          { name: 'batch_no', label: 'Batch no.', required: true, list: true },
          { name: 'order_id', label: 'Production order', type: 'ref', ref: 'orders', list: true },
          { name: 'product_id', label: 'Product', type: 'ref', ref: 'products', list: true },
          { name: 'mfg_date', label: 'Mfg date', type: 'date', list: true },
          { name: 'exp_date', label: 'Expiry', type: 'date', list: true },
          { name: 'output_qty', label: 'Output qty', type: 'number', list: true },
          { name: 'ccp_log', label: 'CCP log', type: 'lines', columns: [{ name: 'ccp', label: 'CCP' }, { name: 'limit', label: 'Critical limit' }, { name: 'actual', label: 'Actual' }, { name: 'ok', label: 'OK?' }] },
          { name: 'status', label: 'Status', type: 'select', options: o('in_process', 'qc_hold', 'released', 'rejected'), list: true, filter: true, default: 'in_process' },
        ],
      },
      shelf_life: {
        title: 'Shelf-life studies', singular: 'Shelf-life study',
        fields: [
          { name: 'product_id', label: 'Product', type: 'ref', ref: 'products', required: true, list: true },
          { name: 'batch_no', label: 'Batch no.', list: true },
          { name: 'batch_size', label: 'Batch size' },
          { name: 'packing_material', label: 'Packing material', list: true },
          { name: 'protocol', label: 'Testing protocol', type: 'textarea' },
          { name: 'pulls', label: 'Pull points & results', type: 'lines', columns: [{ name: 'day', label: 'Day' }, { name: 'parameter', label: 'Parameter' }, { name: 'result', label: 'Result' }, { name: 'ok', label: 'OK?' }] },
          { name: 'claimed_days', label: 'Claimed shelf life (days)', type: 'number', list: true },
          { name: 'status', label: 'Status', type: 'select', options: o('running', 'completed', 'failed'), list: true, filter: true, default: 'running' },
        ],
      },
      dispatches: {
        title: 'Dispatch', singular: 'Dispatch',
        fields: [
          { name: 'date', label: 'Date', type: 'date', required: true, list: true },
          { name: 'batch_id', label: 'Batch', type: 'ref', ref: 'batches', list: true },
          customer,
          { name: 'qty', label: 'Qty', type: 'number', list: true },
          { name: 'vehicle', label: 'Vehicle / LR no.' },
          { name: 'invoice_id', label: 'Invoice', type: 'ref', ref: 'invoices' },
          { name: 'temperature', label: 'Dispatch temperature' },
        ],
      },
    },
  },

  qc: {
    label: 'QC',
    collections: {
      specifications: {
        title: 'Specifications', singular: 'Specification', approvable: true,
        fields: [
          { name: 'name', label: 'Name', required: true, list: true },
          { name: 'applies_to', label: 'Applies to', type: 'select', options: o('raw_material', 'packaging', 'in_process', 'finished_good'), list: true, filter: true },
          { name: 'parameters', label: 'Parameters', type: 'lines', columns: [{ name: 'parameter', label: 'Parameter' }, { name: 'method', label: 'Method' }, { name: 'min', label: 'Min' }, { name: 'max', label: 'Max' }, { name: 'unit', label: 'Unit' }] },
          { name: 'reference', label: 'Reference (FSSR / IS)', list: true },
        ],
      },
      tests: {
        title: 'QC tests', singular: 'QC test', approvable: true,
        fields: [
          { name: 'ref', label: 'Ref', list: true, auto: 'QC' },
          { name: 'stage', label: 'Stage', type: 'select', options: o('incoming', 'in_process', 'finished', 'stability'), list: true, filter: true },
          { name: 'batch_id', label: 'Batch', type: 'ref', ref: 'batches', list: true },
          { name: 'item_id', label: 'Material', type: 'ref', ref: 'items' },
          { name: 'spec_id', label: 'Specification', type: 'ref', ref: 'specifications' },
          { name: 'tested_on', label: 'Tested on', type: 'date', list: true },
          { name: 'results', label: 'Results', type: 'lines', columns: [{ name: 'parameter', label: 'Parameter' }, { name: 'result', label: 'Result' }, { name: 'pass', label: 'Pass?' }] },
          { name: 'verdict', label: 'Verdict', type: 'select', options: o('pending', 'pass', 'fail', 'conditional'), list: true, filter: true, default: 'pending' },
          owner,
        ],
      },
      reports: {
        title: 'Test reports', singular: 'Test report', customer: true, approvable: true,
        fields: [
          { name: 'number', label: 'Report no.', list: true, auto: 'TR' },
          customer,
          { name: 'sample', label: 'Sample', required: true, list: true },
          { name: 'batch', label: 'Batch / lot' },
          { name: 'received_on', label: 'Received', type: 'date', list: true },
          { name: 'reported_on', label: 'Reported', type: 'date', list: true },
          { name: 'results', label: 'Results', type: 'lines', columns: [{ name: 'parameter', label: 'Test parameter' }, { name: 'unit', label: 'Unit' }, { name: 'method', label: 'Method' }, { name: 'result', label: 'Result' }, { name: 'loq', label: 'LOQ/LOD' }, { name: 'limit', label: 'Limit' }] },
          { name: 'status', label: 'Status', type: 'select', options: o('draft', 'reviewed', 'approved', 'issued'), list: true, filter: true, default: 'draft', staffOnly: true },
          { name: 'remarks', label: 'Remarks', type: 'textarea' },
        ],
      },
    },
  },

  inventory: {
    label: 'Inventory',
    collections: {
      items: {
        title: 'Items', singular: 'Item',
        fields: [
          { name: 'code', label: 'Code', list: true },
          { name: 'name', label: 'Name', required: true, list: true },
          { name: 'item_type', label: 'Type', type: 'select', options: o('raw_material', 'packaging', 'finished_good', 'consumable', 'spare'), list: true, filter: true },
          { name: 'uom', label: 'UOM', list: true },
          { name: 'reorder_level', label: 'Reorder level', type: 'number', list: true },
          { name: 'stock', label: 'Stock on hand', type: 'number', list: true, computed: true },
          { name: 'storage', label: 'Storage condition' },
        ],
      },
      suppliers: {
        title: 'Suppliers', singular: 'Supplier',
        fields: [
          { name: 'name', label: 'Name', required: true, list: true },
          { name: 'contact', label: 'Contact', list: true },
          { name: 'mobile', label: 'Mobile', list: true },
          { name: 'fssai_no', label: 'FSSAI No.' },
          { name: 'approval', label: 'Approval', type: 'select', options: o('pending', 'approved', 'on_watch', 'blocked'), list: true, filter: true, default: 'pending' },
          { name: 'next_review', label: 'Next review', type: 'date', list: true, warnDays: 30 },
          { name: 'gstin', label: 'GSTIN' },
          { name: 'address', label: 'Address', type: 'textarea' },
          { name: 'bank_name', label: 'Bank' },
          { name: 'bank_account', label: 'Account no.' },
          { name: 'ifsc', label: 'IFSC' },
        ],
      },
      movements: {
        title: 'Stock movements', singular: 'Stock movement',
        fields: [
          { name: 'date', label: 'Date', type: 'date', required: true, list: true },
          { name: 'item_id', label: 'Item', type: 'ref', ref: 'items', required: true, list: true },
          { name: 'direction', label: 'In / out', type: 'select', options: o('in', 'out'), required: true, list: true, filter: true },
          { name: 'qty', label: 'Qty', type: 'number', required: true, list: true },
          { name: 'lot', label: 'Lot / batch', list: true },
          { name: 'supplier_id', label: 'Supplier', type: 'ref', ref: 'suppliers' },
          { name: 'expiry', label: 'Expiry', type: 'date' },
          { name: 'reason', label: 'Reason', type: 'select', options: o('purchase', 'production_issue', 'production_output', 'sale', 'return', 'adjustment', 'wastage') },
        ],
      },
      purchase_orders: {
        title: 'Purchase orders', singular: 'Purchase order', approvable: true,
        fields: [
          { name: 'number', label: 'PO no.', list: true, auto: 'PUR' },
          { name: 'supplier_id', label: 'Supplier', type: 'ref', ref: 'suppliers', required: true, list: true },
          { name: 'template_id', label: 'Template', type: 'ref', ref: 'templates' },
          { name: 'date', label: 'PO date', type: 'date', list: true },
          { name: 'items', label: 'Items', type: 'lines', columns: lineCols },
          { name: 'tax_rate', label: 'GST %', type: 'number', default: 18 },
          { name: 'total', label: 'Total', type: 'money', list: true, computed: true },
          { name: 'status', label: 'Status', type: 'select', options: o('draft', 'sent', 'received', 'closed', 'cancelled'), list: true, filter: true, default: 'draft' },
          { name: 'received_on', label: 'Material received', type: 'date' },
          { name: 'supplier_invoice', label: 'Supplier invoice no.' },
          { name: 'terms', label: 'Terms', type: 'textarea' },
        ],
      },
    },
  },

  pdca: {
    label: 'PDCA',
    collections: {
      cycles: {
        title: 'PDCA cycles', singular: 'PDCA cycle',
        fields: [
          { name: 'title', label: 'Title', required: true, list: true },
          { name: 'objective', label: 'Objective', type: 'textarea' },
          { name: 'stage', label: 'Stage', type: 'select', options: o('plan', 'do', 'check', 'act', 'closed'), list: true, filter: true, default: 'plan' },
          owner, due('Target date', ['closed']),
          { name: 'plan_notes', label: 'Plan', type: 'textarea' },
          { name: 'do_notes', label: 'Do', type: 'textarea' },
          { name: 'check_notes', label: 'Check', type: 'textarea' },
          { name: 'act_notes', label: 'Act', type: 'textarea' },
        ],
      },
    },
  },
};

// Flat lookup: collection name -> { module, ...definition }
export const collections = Object.fromEntries(
  Object.entries(modules).flatMap(([m, def]) =>
    Object.entries(def.collections).map(([c, cdef]) => [c, { module: m, name: c, ...cdef }])),
);

// Admin-area modules (not record collections) that also take permissions.
export const adminModules = {
  activities: 'Activities',
  tickets: 'IT support',
  templates: 'Templates',
  users: 'Users',
  roles: 'Roles',
  menus: 'Menus',
};

export const USER_TYPES = ['super_admin', 'it_support', 'admin', 'manager', 'employee', 'customer'];
export const PLATFORM_TYPES = ['super_admin', 'it_support'];

// Line totals for quotations and invoices.
export function computeTotal(rec) {
  const sub = (rec.items || []).reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const afterDisc = sub * (1 - (Number(rec.discount) || 0) / 100);
  return Math.round(afterDisc * (1 + (Number(rec.tax_rate) || 0) / 100) * 100) / 100;
}

// Default menu: the order modules appear in the sidebar. Organisations can override it.
export function defaultMenu() {
  return [
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'activities', label: 'My activities' },
    ...Object.entries(modules).map(([m, def]) => ({
      key: m, label: def.label,
      children: Object.entries(def.collections).map(([c, cd]) => ({ key: c, label: cd.title })),
    })),
    { key: 'tickets', label: 'IT support' },
    { key: 'admin', label: 'Administration', children: [
      { key: 'users', label: 'Users' }, { key: 'roles', label: 'Roles & activities' },
      { key: 'menus', label: 'Menu management' }, { key: 'templates', label: 'Templates' },
      { key: 'audit', label: 'Audit trail' }] },
  ];
}
