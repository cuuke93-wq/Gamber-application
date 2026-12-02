/** Platform-level permissions, enforced on every admin endpoint by the PermissionGuard. */
export const PLATFORM_PERMISSIONS: Record<string, string> = {
  'members.review': 'Review, approve and reject member applications',
  'members.view_sensitive': 'Decrypt identity, salary and guarantor information',
  'members.manage': 'Suspend members and manage membership status',
  'vip.manage': 'Approve VIP upgrades and configure VIP policy',
  'businesses.review': 'Review, approve and reject business applications',
  'businesses.manage': 'Suspend businesses and manage business records',
  'catalog.moderate': 'Moderate products and services',
  'categories.manage': 'Manage business categories',
  'discounts.manage': 'Create and edit membership discount rules',
  'payments.view': 'View transactions and payment attempts',
  'payments.refund': 'Approve refunds',
  'bnpl.manage': 'Approve credit, manage BNPL accounts and repayments',
  'hospitals.monitor': 'Monitor hospitals, appointments and queues',
  'hotels.monitor': 'Monitor hotels and reservations',
  'revenue.view': 'View platform revenue and financial reports',
  'commissions.manage': 'Configure commission rules',
  'settlements.manage': 'Create, approve and pay business settlements',
  'subscriptions.manage': 'Manage subscription plans',
  'ads.manage': 'Approve advertising campaigns and manage packages',
  'geo.manage': 'Manage countries, cities and regulated-service switches',
  'fx.manage': 'Manage currencies and exchange rates',
  'notifications.manage': 'Send platform notifications',
  'support.handle': 'Handle support tickets',
  'reports.view': 'View operational reports',
  'roles.manage': 'Manage administrator roles and permissions',
  'audit.view': 'View audit logs',
  'settings.manage': 'Change system settings',
};

export const PLATFORM_ROLES: { code: string; name: string; description: string; permissions: string[] | '*' }[] = [
  { code: 'super_admin', name: 'Super Administrator', description: 'Complete platform authority', permissions: '*' },
  {
    code: 'financial_admin', name: 'Financial Administrator', description: 'Payments, BNPL, revenue and settlements',
    permissions: ['payments.view', 'payments.refund', 'bnpl.manage', 'revenue.view', 'commissions.manage', 'settlements.manage', 'subscriptions.manage', 'fx.manage', 'reports.view'],
  },
  {
    code: 'verification_officer', name: 'Verification Officer', description: 'Member and business verification',
    permissions: ['members.review', 'members.view_sensitive', 'businesses.review', 'vip.manage', 'reports.view'],
  },
  { code: 'support_agent', name: 'Customer Support Agent', description: 'Handles tickets and complaints', permissions: ['support.handle', 'payments.view'] },
];

/** Business-scoped permissions for staff accounts. Owners implicitly hold all of them. */
export const BUSINESS_PERMISSIONS: Record<string, string> = {
  'pos.charge': 'Create QR payment requests and confirm static-QR amounts',
  'orders.manage': 'View and update orders',
  'products.manage': 'Add, edit and delete products',
  'services.manage': 'Manage services and service bookings',
  'bookings.manage': 'Manage service bookings',
  'queue.manage': 'Operate the hospital reception queue',
  'doctors.manage': 'Manage departments, doctors and schedules',
  'rooms.manage': 'Manage room types and rooms',
  'reservations.manage': 'Manage hotel reservations and guests',
  'reports.view': 'View sales, analytics and transactions',
  'finance.view': 'View settlements, subscriptions and advertising',
  'staff.manage': 'Manage staff accounts',
  'settings.manage': 'Edit business profile and settings',
};

export const STAFF_ROLE_DEFAULTS: Record<string, string[]> = {
  manager: Object.keys(BUSINESS_PERMISSIONS).filter((p) => p !== 'staff.manage'),
  cashier: ['pos.charge', 'orders.manage'],
  sales: ['orders.manage', 'products.manage', 'pos.charge'],
  booking_manager: ['bookings.manage', 'services.manage', 'reservations.manage'],
  receptionist: ['queue.manage', 'pos.charge'],
  hospital_manager: ['queue.manage', 'doctors.manage', 'reports.view', 'pos.charge', 'services.manage'],
  doctor: ['queue.manage'],
  hotel_manager: ['rooms.manage', 'reservations.manage', 'reports.view', 'pos.charge'],
};
