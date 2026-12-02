# GAMBER API reference

Base URL: `/api`. JSON in/out. Authentication: `gamber_session` httpOnly cookie (web) or `Authorization: Bearer <token>` (mobile, token returned by login when header `x-client: mobile` is sent).
Cookie-authenticated writes must send `X-Requested-With: gamber` (CSRF protection). Money is integer minor units (cents) with a currency code; percentages are basis points (500 = 5%).

Legend: 🌐 public · 🔑 signed-in user · 🛡 platform permission required · 🏪 business permission checked in handler.

## admin

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/admin/dashboard` | 🛡 reports.view | dashboard |
| GET | `/api/admin/hospitals` | 🛡 hospitals.monitor | hospitals |
| GET | `/api/admin/hotels` | 🛡 hotels.monitor | hotels |
| GET | `/api/admin/products` | 🛡 catalog.moderate | products |
| PATCH | `/api/admin/products/:id` | 🛡 catalog.moderate | moderateProduct |
| GET | `/api/admin/jobs` | 🛡 settings.manage | jobs |
| POST | `/api/admin/jobs/:name/run` | 🛡 settings.manage | run |
| POST | `/api/support/tickets` | 🔑 | open |
| GET | `/api/support/tickets` | 🔑 | mine |
| GET | `/api/support/tickets/:id` | 🔑 | ticket |
| POST | `/api/public/inquiries` | 🌐 | website contact / partnership enquiry (5/min per IP; honeypot field `website`) |
| GET | `/api/admin/inquiries` | 🛡 support.handle | list enquiries (`status`, `kind`, paging) |
| PATCH | `/api/admin/inquiries/:id` | 🛡 support.handle | update status / internal note (audited) |
| POST | `/api/support/tickets/:id/messages` | 🔑 | reply (multipart file upload) |
| GET | `/api/admin/support` | 🛡 support.handle | queue |
| PATCH | `/api/admin/support/:id` | 🛡 support.handle | update |
| GET | `/api/admin/reports` | 🛡 reports.view | reports |

## auth

| Method | Path | Access | Handler |
|---|---|---|---|
| POST | `/api/register` | 🌐 | register |
| POST | `/api/login` | 🌐 | login |
| POST | `/api/2fa/verify` | 🌐 | verify2fa |
| POST | `/api/logout` | 🌐 | logout |
| GET | `/api/me` | 🔑 | me |
| POST | `/api/verify/resend` | 🔑 | resend |
| POST | `/api/verify` | 🔑 | verify |
| POST | `/api/password/forgot` | 🌐 | forgot |
| POST | `/api/password/reset` | 🌐 | reset |
| POST | `/api/password/change` | 🔑 | change |
| POST | `/api/pin` | 🔑 | setPin |
| POST | `/api/2fa/setup` | 🔑 | setup2fa |
| POST | `/api/2fa/enable` | 🔑 | enable2fa |
| POST | `/api/2fa/disable` | 🔑 | disable2fa |

## bnpl

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/bnpl` | 🔑 | overview |
| POST | `/api/bnpl/apply` | 🔑 | apply |
| POST | `/api/bnpl/repay` | 🔑 | repay |
| POST | `/api/bnpl/close` | 🔑 | close |
| GET | `/api/admin/bnpl` | 🛡 bnpl.manage | dashboard |
| GET | `/api/admin/bnpl/accounts/:id` | 🛡 bnpl.manage | accountDetail |
| POST | `/api/admin/bnpl/applications/:id/decision` | 🛡 bnpl.manage | decide |
| POST | `/api/admin/bnpl/accounts/:id/status` | 🛡 bnpl.manage | setStatus |
| GET | `/api/admin/bnpl/repayments` | 🛡 bnpl.manage | repayments |

## businesses

| Method | Path | Access | Handler |
|---|---|---|---|
| POST | `/api/businesses` | 🔑 | register |
| GET | `/api/businesses/:id/manage` | 🏪 | manageDetail |
| PATCH | `/api/businesses/:id` | 🏪 | update |
| POST | `/api/businesses/:id/documents` | 🏪 | uploadDoc (multipart file upload) |
| POST | `/api/businesses/:id/images` | 🏪 | uploadImage (multipart file upload) |
| POST | `/api/businesses/:id/resubmit` | 🏪 | resubmit |
| GET | `/api/businesses/:id/qr` | 🏪 | qr |
| POST | `/api/businesses/:id/qr/rotate` | 🏪 | rotateQr |
| GET | `/api/businesses/:id/staff` | 🏪 | staff |
| POST | `/api/businesses/:id/staff` | 🏪 | addStaff |
| PATCH | `/api/businesses/:id/staff/:staffId` | 🏪 | updateStaff |
| DELETE | `/api/businesses/:id/staff/:staffId` | 🏪 | removeStaff |
| GET | `/api/admin/businesses` | 🛡 businesses.review | adminList |
| GET | `/api/admin/businesses/:id` | 🛡 businesses.review | adminDetail |
| POST | `/api/admin/businesses/:id/decision` | 🛡 businesses.review | decide |
| POST | `/api/admin/businesses/:id/status` | 🛡 businesses.manage | setStatus |
| POST | `/api/admin/businesses/:id/financial` | 🛡 businesses.review | financial |

## catalog

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/businesses/:id/products` | 🏪 | listProducts |
| POST | `/api/businesses/:id/products` | 🏪 | createProduct |
| PATCH | `/api/businesses/:id/products/:pid` | 🏪 | updateProduct |
| DELETE | `/api/businesses/:id/products/:pid` | 🏪 | deleteProduct |
| POST | `/api/businesses/:id/products/:pid/images` | 🏪 | productImage (multipart file upload) |
| DELETE | `/api/businesses/:id/products/:pid/images/:imageId` | 🏪 | deleteImage |
| GET | `/api/businesses/:id/services` | 🏪 | listServices |
| POST | `/api/businesses/:id/services` | 🏪 | createService |
| PATCH | `/api/businesses/:id/services/:sid` | 🏪 | updateService |
| POST | `/api/businesses/:id/services/:sid/image` | 🏪 | serviceImage (multipart file upload) |
| GET | `/api/businesses/:id/bookings` | 🏪 | bookings |
| PATCH | `/api/businesses/:id/bookings/:bid` | 🏪 | updateBooking |
| GET | `/api/businesses/:id/orders` | 🏪 | businessOrders |
| PATCH | `/api/businesses/:id/orders/:oid` | 🏪 | updateOrder |
| GET | `/api/market/products` | 🌐 | products |
| GET | `/api/market/products/:id` | 🌐 | product |
| GET | `/api/market/businesses` | 🌐 | businesses (`q`, `categoryId`, `kind`, `countryId`, `cityId`, `lat`/`lng`/`radiusKm`) |
| GET | `/api/market/businesses/:slug` | 🌐 | business |
| GET | `/api/market/home` | 🌐 | home |
| POST | `/api/market/businesses/:id/reviews` | 🔑 | review |
| POST | `/api/market/services/:id/book` | 🔑 | bookService |
| GET | `/api/bookings` | 🔑 | myBookings |
| GET | `/api/cart` | 🔑 | cart |
| POST | `/api/cart` | 🔑 | addToCart |
| PATCH | `/api/cart/:productId` | 🔑 | setQty |
| DELETE | `/api/cart/:productId` | 🔑 | removeFromCart |
| POST | `/api/orders/checkout` | 🔑 | checkout |
| GET | `/api/orders` | 🔑 | myOrders |
| GET | `/api/orders/:id` | 🔑 | order |
| POST | `/api/orders/:id/cancel` | 🔑 | cancel |

## geo

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/geo` | 🌐 | all |
| GET | `/api/admin/geo` | 🛡 geo.manage | adminAll |
| POST | `/api/admin/countries` | 🛡 geo.manage | addCountry |
| PATCH | `/api/admin/countries/:id` | 🛡 geo.manage | updateCountry |
| POST | `/api/admin/cities` | 🛡 geo.manage | addCity |
| PATCH | `/api/admin/cities/:id` | 🛡 geo.manage | updateCity |
| POST | `/api/admin/districts` | 🛡 geo.manage | addDistrict |
| GET | `/api/admin/fx` | 🛡 fx.manage | rates |
| POST | `/api/admin/fx` | 🛡 fx.manage | addRate |
| PATCH | `/api/admin/currencies/:code` | 🛡 fx.manage | updateCurrency |
| POST | `/api/admin/categories` | 🛡 categories.manage | addCategory |
| PATCH | `/api/admin/categories/:id` | 🛡 categories.manage | updateCategory |

## hospitals

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/businesses/:id/departments` | 🏪 | departments |
| POST | `/api/businesses/:id/departments` | 🏪 | addDepartment |
| PATCH | `/api/businesses/:id/departments/:did` | 🏪 | updateDepartment |
| GET | `/api/businesses/:id/doctors` | 🏪 | doctors |
| POST | `/api/businesses/:id/doctors` | 🏪 | addDoctor |
| PATCH | `/api/businesses/:id/doctors/:did` | 🏪 | updateDoctor |
| POST | `/api/businesses/:id/doctors/:did/photo` | 🏪 | doctorPhoto (multipart file upload) |
| PUT | `/api/businesses/:id/doctors/:did/schedules` | 🏪 | setSchedules |
| GET | `/api/hospitals/:id` | 🌐 | hospital |
| GET | `/api/doctors/:id/availability` | 🌐 | availability |
| POST | `/api/appointments` | 🔑 | book |
| GET | `/api/appointments` | 🔑 | mine |
| GET | `/api/appointments/:id` | 🔑 | ticket |
| POST | `/api/appointments/:id/cancel` | 🏪 | cancel |
| POST | `/api/appointments/:id/reschedule` | 🏪 | reschedule |
| GET | `/api/businesses/:id/queue` | 🏪 | queue |
| POST | `/api/businesses/:id/queue/walk-in` | 🏪 | walkIn |
| POST | `/api/businesses/:id/queue/check-in` | 🏪 | checkIn |
| POST | `/api/businesses/:id/queue/tickets/:tid/action` | 🏪 | action |
| POST | `/api/businesses/:id/queue/doctors/:did/call-next` | 🏪 | callNext |
| GET | `/api/businesses/:id/hospital/reports` | 🏪 | reports |
| GET | `/api/businesses/:id/queue/stream` | 🏪 | staffStream (SSE stream) |
| GET | `/api/public/queue/:token` | 🌐 | display |
| GET | `/api/public/queue/:token/stream` | 🌐 | displayStream (SSE stream) |

## hotels

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/businesses/:id/room-types` | 🏪 | roomTypes |
| POST | `/api/businesses/:id/room-types` | 🏪 | addRoomType |
| PATCH | `/api/businesses/:id/room-types/:tid` | 🏪 | updateRoomType |
| POST | `/api/businesses/:id/room-types/:tid/images` | 🏪 | roomImage (multipart file upload) |
| POST | `/api/businesses/:id/rooms` | 🏪 | addRooms |
| PATCH | `/api/businesses/:id/rooms/:rid` | 🏪 | updateRoom |
| DELETE | `/api/businesses/:id/rooms/:rid` | 🏪 | deleteRoom |
| GET | `/api/businesses/:id/hotel/availability` | 🏪 | calendar |
| GET | `/api/businesses/:id/reservations` | 🏪 | reservations |
| PATCH | `/api/businesses/:id/reservations/:rid` | 🏪 | updateReservation |
| GET | `/api/businesses/:id/guests` | 🏪 | guests |
| GET | `/api/businesses/:id/hotel/analytics` | 🏪 | analytics |
| GET | `/api/hotels/:id/rooms` | 🌐 | publicRooms |
| POST | `/api/reservations` | 🔑 | reserve |
| GET | `/api/reservations` | 🔑 | mine |
| GET | `/api/reservations/:id` | 🔑 | one |
| POST | `/api/reservations/:id/cancel` | 🔑 | cancel |

## members

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/members/application` | 🔑 | myApplication |
| PUT | `/api/members/application` | 🔑 | saveApplication |
| POST | `/api/members/application/documents` | 🔑 | uploadDocument (multipart file upload) |
| DELETE | `/api/members/application/documents/:id` | 🔑 | deleteDocument |
| POST | `/api/members/application/submit` | 🔑 | submit |
| GET | `/api/members/card` | 🔑 | card |
| POST | `/api/cards/verify` | 🏪 | verifyCard |
| GET | `/api/admin/members` | 🛡 members.review | list |
| GET | `/api/admin/members/:id` | 🛡 members.review | detail |
| POST | `/api/admin/members/:id/decision` | 🛡 members.review | decide |
| POST | `/api/admin/members/:id/status` | 🛡 members.manage | setStatus |
| POST | `/api/admin/members/:id/guarantor/verify` | 🛡 members.review | verifyGuarantor |

## payments

| Method | Path | Access | Handler |
|---|---|---|---|
| POST | `/api/qr/resolve` | 🔑 | resolve |
| POST | `/api/payments/:ref/claim` | 🔑 | claim |
| POST | `/api/qr/static/intents` | 🔑 | staticIntent |
| GET | `/api/payments/:ref` | 🏪 | get |
| POST | `/api/payments/:ref/pay` | 🔑 | pay |
| POST | `/api/payments/:ref/cancel` | 🏪 | cancel |
| POST | `/api/payments/callbacks/:provider` | 🌐 | callback |
| POST | `/api/payments/:ref/sandbox` | 🔑 | simulate |
| GET | `/api/payments` | 🔑 | mine |
| GET | `/api/receipts` | 🏪 | receipts |
| GET | `/api/receipts/:number` | 🏪 | receipt |
| POST | `/api/payments/:ref/refunds` | 🏪 | refund |
| POST | `/api/businesses/:id/pos/requests` | 🏪 | createRequest |
| GET | `/api/businesses/:id/pos/pending` | 🏪 | pending |
| POST | `/api/businesses/:id/pos/:ref/confirm` | 🏪 | confirmStatic |
| GET | `/api/businesses/:id/transactions` | 🏪 | businessTx |
| GET | `/api/admin/payments` | 🛡 payments.view | adminList |
| GET | `/api/admin/payments/:ref` | 🛡 payments.view | adminDetail |
| GET | `/api/admin/refunds` | 🛡 payments.view | refunds |
| POST | `/api/admin/refunds/:id/decision` | 🛡 payments.refund | refundDecision |
| GET | `/api/admin/reconciliation` | 🛡 payments.view | reconciliation |
| GET | `/api/admin/payments-suspicious` | 🛡 payments.view | suspicious |
| GET | `/api/admin/payment-providers` | 🛡 payments.view | providers |
| PATCH | `/api/admin/payment-providers/:code` | 🛡 settings.manage | updateProvider |

## pricing

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/membership/vip-progress` | 🔑 | vipProgressMe |
| GET | `/api/businesses/:id/discounts` | 🔑 | businessDiscounts |
| GET | `/api/admin/discounts` | 🛡 discounts.manage | list |
| POST | `/api/admin/discounts` | 🛡 discounts.manage | create |
| PATCH | `/api/admin/discounts/:id` | 🛡 discounts.manage | update |
| DELETE | `/api/admin/discounts/:id` | 🛡 discounts.manage | remove |
| GET | `/api/admin/discounts/report` | 🛡 discounts.manage | report |
| GET | `/api/admin/vip` | 🛡 vip.manage | vipList |
| POST | `/api/admin/vip/:id/decision` | 🛡 vip.manage | vipDecision |
| POST | `/api/admin/members/:id/membership` | 🛡 vip.manage | setLevel |

## revenue

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/admin/commissions` | 🛡 commissions.manage | commissions |
| POST | `/api/admin/commissions` | 🛡 commissions.manage | addCommission |
| PATCH | `/api/admin/commissions/:id` | 🛡 commissions.manage | updateCommission |
| GET | `/api/subscription-plans` | 🔑 | plans |
| GET | `/api/admin/subscriptions` | 🛡 subscriptions.manage | adminSubs |
| PATCH | `/api/admin/subscription-plans/:id` | 🛡 subscriptions.manage | updatePlan |
| GET | `/api/businesses/:id/subscription` | 🏪 | businessSub |
| POST | `/api/businesses/:id/subscription` | 🏪 | subscribe |
| GET | `/api/ad-packages` | 🏪 | packages |
| GET | `/api/businesses/:id/campaigns` | 🏪 | campaigns |
| POST | `/api/businesses/:id/campaigns` | 🏪 | createCampaign |
| GET | `/api/admin/advertising` | 🛡 ads.manage | adminAds |
| POST | `/api/admin/advertising/:id/decision` | 🛡 ads.manage | adDecision |
| PATCH | `/api/admin/ad-packages/:id` | 🛡 ads.manage | updatePackage |
| GET | `/api/admin/settlements` | 🛡 settlements.manage | settlements |
| POST | `/api/admin/settlements/generate` | 🛡 settlements.manage | generate |
| POST | `/api/admin/settlements/:id/approve` | 🛡 settlements.manage | approve |
| POST | `/api/admin/settlements/:id/pay` | 🛡 settlements.manage | pay |
| POST | `/api/admin/settlements/:id/cancel` | 🛡 settlements.manage | cancelSettlement |
| GET | `/api/businesses/:id/settlements` | 🏪 | businessSettlements |
| GET | `/api/settlements/:id/statement.csv` | 🏪 | statement |
| GET | `/api/admin/revenue` | 🛡 revenue.view | revenue |
| GET | `/api/businesses/:id/analytics` | 🏪 | analytics |

## system

| Method | Path | Access | Handler |
|---|---|---|---|
| GET | `/api/files/public/:id` | 🌐 | publicFile |
| GET | `/api/files/:id` | 🔑 | privateFile |
| GET | `/api/notifications` | 🔑 | notifications |
| POST | `/api/notifications/read` | 🔑 | read |
| POST | `/api/admin/notifications/broadcast` | 🛡 notifications.manage | broadcast |
| GET | `/api/admin/notifications/deliveries` | 🛡 notifications.manage | deliveries |
| GET | `/api/admin/settings` | 🛡 settings.manage | settings |
| PATCH | `/api/admin/settings` | 🛡 settings.manage | updateSettings |
| GET | `/api/admin/roles` | 🛡 roles.manage | roles |
| POST | `/api/admin/roles` | 🛡 roles.manage | createRole |
| PATCH | `/api/admin/roles/:id` | 🛡 roles.manage | updateRole |
| POST | `/api/admin/administrators` | 🛡 roles.manage | createAdmin |
| POST | `/api/admin/administrators/:userId/roles` | 🛡 roles.manage | setAdminRoles |
| GET | `/api/admin/audit-logs` | 🛡 audit.view | auditLogs |
| GET | `/api/admin/file-access-logs` | 🛡 audit.view | fileAccess |
| GET | `/api/health` | 🌐 | health |
