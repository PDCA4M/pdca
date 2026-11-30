# pdca.in v3

One web application for food businesses, served at **pdca.in/v3/**. It covers CRM, regulatory, quality, production, QC, inventory and PDCA improvement cycles, plus an IT support desk. Many organisations share one platform, and each organisation's data is kept separate.

v3 is a fresh Node.js and MariaDB rebuild. It follows the data model of the current ASP.NET site (`pdca4_API_code` / `pdca4_UI_code`): clients, roles assigned to activities, service and quality templates, quality docs and audits, product templates (batch sheet, material stock, shelf life, dispatch), test reports, purchase orders, regulations and IT tickets. It also follows the earlier PFS / Smart Food Lab CRM prototypes: leads, quotations, invoices with GST and bank details, and cash flow.

## Logins and hierarchy

| Login | Belongs to | What they do |
|---|---|---|
| **Super admin** | Platform | Creates organisations and their first admin. Sets each organisation's plan, modules, user limit and validity. Manages global templates. Can **Open** any organisation and work in it as its admin. |
| **IT support** | Platform | Sees and works IT tickets from every organisation. Has no access to business data. |
| **Admin** | Organisation | Full control of the organisation: users, roles and permissions, activities, menu, templates and audit trail. |
| **Manager** | Organisation | Uses their role's permissions. With no role, they can view, create, edit and approve in every module. |
| **Employee** | Organisation | Uses their role's permissions. With no role, they can view, create and edit. |
| **Customer** | Organisation | A customer portal. They see only their own company's service requests, quotations, invoices, complaints and test reports. They can raise requests, complaints and tickets. |

## Administration

- **Roles & activities.** A role has a name, a description, responsibilities, and a grid of **view / create / edit / delete / approve** permissions for every screen. Activities are assigned to a role (everyone holding it) or to a person. Each has a frequency (once, daily, weekly, monthly…) and a due date. People see them under **My activities** and mark them done.
- **Menu management.** Rename, reorder or hide menu groups and items for your organisation. People still only see screens their role allows.
- **Template management.** Letterheads for quotations, invoices, purchase orders and test reports (company, GSTIN, logo, signature, bank, UPI, scope and terms), plus checklists, SOPs and other formats. Super admin templates are global.
- **Audit trail.** Every create, update, approve and delete is logged with who made it and when.

## Modules

| Module | Screens |
|---|---|
| CRM | Leads, Customers, Service requests (with sample table), Quotations, Invoices (GST: CGST/SGST or IGST), Jobs, Cash flow |
| Regulatory | Acts, rules & regulations, Licences (FSSAI central/state/registration and others, with expiry warnings), Compliance calendar, Label reviews, Regulatory inspections |
| Quality | Non-conformances, CAPA, Customer complaints, Audits (with checklist), Training & skill matrix, Management reviews (MRM), SOPs & documents |
| Production | Products & recipes (BOM, CCPs), Production orders, Batches (CCP log), Shelf-life studies, Dispatch |
| QC | Specifications, QC tests (incoming, in-process, finished, stability), Test reports |
| Inventory | Items (live stock on hand), Suppliers (approval, bank details), Stock movements, Purchase orders |
| PDCA | PDCA cycles (Plan, Do, Check, Act notes) |
| IT support | Tickets with severity, assignment to the IT team, and a conversation thread |

Quotations, invoices, purchase orders and test reports print to PDF using the chosen template. Approvable records lock once approved: only someone with *approve* permission can change them afterwards.

All module screens are defined in one file, [`shared/modules.js`](shared/modules.js). The API uses it for validation and permissions, and the web app uses it for menus, tables and forms. To add a field or a whole screen, edit that file.

## How it is built

- `api/`: Node 20+, Express 5, MariaDB 10.6+ (MySQL 8 also works). JWT bearer sign-in with bcrypt passwords, throttling of repeated wrong passwords, and temporary passwords that must be changed at first sign-in.
- **Data isolation.** Every business row carries `org_id`, and every query filters by the caller's organisation. As a safety net, the data layer (`api/src/db.js`) refuses to run any query on an organisation's tables that does not filter by `org_id`, unless it runs in the platform team's scope. The tests check this guard and check that one organisation cannot read or change another's records.
- **Subscriptions.** If the super admin suspends an organisation, or its validity date passes, the organisation's users are blocked at sign-in. The staff login limit is enforced when users are added.
- `web/`: React 19 and Vite, built with base path `/v3/`.
- The API answers on `/api` and `/v3/api`. When `web/dist` exists, the same Node service also serves the web app at `/v3/`.
- Tables are created on first start from `api/migrations/*.sql`.

## Run locally

```bash
cp api/.env.example api/.env        # set DATABASE_URL (mysql://…), JWT_SECRET, SUPERADMIN_EMAIL/PASSWORD
npm run install:all
npm run build
set -a; . api/.env; set +a
npm run seed                        # optional: demo organisation (password Demo@12345 for admin@, manager@, qa@, production@, sales@, customer@demo.pdca.in)
npm start                           # http://localhost:4000/v3/
```

For front-end development, run `npm run dev --prefix web`. Vite proxies `/v3/api` to `localhost:4000`.

## Tests

`DATABASE_URL=mysql://... npm test` runs 12 API integration tests against a real MariaDB database. Use a throwaway database, because the tests drop every table in it first. They cover:

- isolation between organisations, including the data-layer guard
- role permissions
- customer scoping
- the staff user limit
- activities
- menu and template management
- IT tickets across organisations
- suspension
- GST totals and approvals
- the audit trail

## Deploying on Hostinger at pdca.in/v3

1. In hPanel, create a MariaDB database and user for the site.
2. Create a **Node.js** web app for the domain, connected to this repository's `main` branch.
   - Build command: `npm run install:all && npm run build`
   - Start command: `npm start`
   - Node 20 or newer
3. Set the environment variables:
   - `DATABASE_URL=mysql://USER:PASSWORD@127.0.0.1:3306/DBNAME`. Use `127.0.0.1`, not `localhost` and not the `srvNNNN.hstgr.io` host.
   - `JWT_SECRET`: a long random string
   - `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD`
   - `CORS_ORIGINS=https://pdca.in`
4. On first start the app creates its tables and the super admin. Sign in at `https://<domain>/v3/` and change the temporary password.

If pdca.in itself stays on its current server, choose one of these:
- **Proxy:** forward `/v3/` from that server to the Hostinger Node app. For IIS, use URL Rewrite + ARR. For nginx: `location /v3/ { proxy_pass https://<node-app-domain>/v3/; }`.
- **Static front end:** build with `VITE_API_URL=https://<node-app-domain>/api`, and upload `web/dist/*` to the `/v3` folder of pdca.in. For Apache or LiteSpeed, `web/public/.htaccess` handles page refreshes. Add `https://pdca.in` to `CORS_ORIGINS`.

## Moving data from the current site

The current site's SQL Server tables map to v3 screens. Some examples:

- `Client` → Customers
- `rola` / `activity` / `assignrole_toactivities` → Roles and Activities
- `Template` → quotation templates
- `serviceoffer` → Quotations
- `Invoice` → Invoices
- `NCandCAtable` → Non-conformances and CAPA
- `Shelflifestudy` → Shelf-life studies
- `TestReport` / `TestResult` → Test reports
- `Purchaseorder` → Purchase orders
- `vendor` → Suppliers
- `Information` → Acts, rules & regulations
- `ItSupport` / `Ticket` → IT support

An import script can be added once there is an export (CSV or a SQL Server backup) of the current database.
