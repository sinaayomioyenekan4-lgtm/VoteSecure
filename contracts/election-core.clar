(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-INVALID-PHASE u101)
(define-constant ERR-PHASE-EXPIRED u102)
(define-constant ERR-PHASE-NOT-STARTED u103)
(define-constant ERR-ELECTION-NOT-FOUND u104)
(define-constant ERR-INVALID-CANDIDATE u105)
(define-constant ERR-INVALID-TIMESTAMP u106)
(define-constant ERR-ALREADY-INITIALIZED u107)
(define-constant ERR-NOT-INITIALIZED u108)
(define-constant ERR-INVALID-ADMIN u109)
(define-constant ERR-PHASE-LOCKED u110)

(define-constant PHASE-REGISTRATION u0)
(define-constant PHASE-VOTING u1)
(define-constant PHASE-REVEAL u2)
(define-constant PHASE-CLOSED u3)

(define-data-var election-nonce uint u0)
(define-data-var admin principal tx-sender)

(define-map elections
  uint
  {
    title: (string-ascii 120),
    description: (string-utf8 1000),
    candidates: (list 50 uint),
    phase-timings: {
      registration-start: uint,
      registration-end: uint,
      voting-start: uint,
      voting-end: uint,
      reveal-end: uint
    },
    current-phase: uint,
    admin: principal,
    eligibility-contract: principal,
    created-at: uint,
    finalized: bool
  }
)

(define-map election-admins uint (list 10 principal))
(define-map phase-transition-log uint (list 200 { phase: uint, block: uint, caller: principal }))

(define-read-only (get-election (id uint))
  (map-get? elections id)
)

(define-read-only (get-current-phase (id uint))
  (match (map-get? elections id)
    election (ok (get current-phase election))
    (err ERR-ELECTION-NOT-FOUND)
  )
)

(define-read-only (is-admin (id uint) (user principal))
  (let ((admins (default-to (list) (map-get? election-admins id))))
    (ok (or (is-eq user (var-get admin)) (is-some (index-of admins user))))
  )
)

(define-read-only (get-phase-timings (id uint))
  (match (map-get? elections id)
    election (ok (get phase-timings election))
    (err ERR-ELECTION-NOT-FOUND)
  )
)

(define-private (validate-phase-transition (id uint) (new-phase uint))
  (let ((election (unwrap! (map-get? elections id) (err ERR-ELECTION-NOT-FOUND)))
        (timings (get phase-timings election))
        (current-phase (get current-phase election))
        (now block-height))
    (asserts! (>= now (get registration-start timings)) (err ERR-PHASE-NOT-STARTED))
    (match new-phase
      PHASE-VOTING
        (begin
          (asserts! (is-eq current-phase PHASE-REGISTRATION) (err ERR-INVALID-PHASE))
          (asserts! (>= now (get registration-end timings)) (err ERR-PHASE-EXPIRED))
          (ok true))
      PHASE-REVEAL
        (begin
          (asserts! (is-eq current-phase PHASE-VOTING) (err ERR-INVALID-PHASE))
          (asserts! (>= now (get voting-end timings)) (err ERR-PHASE-EXPIRED))
          (ok true))
      PHASE-CLOSED
        (begin
          (asserts! (is-eq current-phase PHASE-REVEAL) (err ERR-INVALID-PHASE))
          (asserts! (>= now (get reveal-end timings)) (err ERR-PHASE-EXPIRED))
          (ok true))
      (err ERR-INVALID-PHASE)))
)

(define-private (log-phase-transition (id uint) (phase uint))
  (let ((current-log (default-to (list) (map-get? phase-transition-log id))))
    (map-set phase-transition-log id (append current-log { phase: phase, block: block-height, caller: tx-sender })))
)

(define-public (initialize-election
    (title (string-ascii 120))
    (description (string-utf8 1000))
    (candidates (list 50 uint))
    (phase-timings {
      registration-start: uint,
      registration-end: uint,
      voting-start: uint,
      voting-end: uint,
      reveal-end: uint
    })
    (eligibility-contract principal))
  (let ((id (var-get election-nonce))
        (start (get registration-start phase-timings)))
    (asserts! (> (len candidates) u0) (err ERR-INVALID-CANDIDATE))
    (asserts! (>= start block-height) (err ERR-INVALID-TIMESTAMP))
    (asserts! (> (get registration-end phase-timings) start) (err ERR-INVALID-TIMESTAMP))
    (asserts! (> (get voting-start phase-timings) (get registration-end phase-timings)) (err ERR-INVALID-TIMESTAMP))
    (asserts! (> (get voting-end phase-timings) (get voting-start phase-timings)) (err ERR-INVALID-TIMESTAMP))
    (asserts! (> (get reveal-end phase-timings) (get voting-end phase-timings)) (err ERR-INVALID-TIMESTAMP))
    (map-set elections id
      {
        title: title,
        description: description,
        candidates: candidates,
        phase-timings: phase-timings,
        current-phase: PHASE-REGISTRATION,
        admin: tx-sender,
        eligibility-contract: eligibility-contract,
        created-at: block-height,
        finalized: false
      }
    )
    (map-set election-admins id (list tx-sender))
    (log-phase-transition id PHASE-REGISTRATION)
    (var-set election-nonce (+ id u1))
    (ok id)
  )
)

(define-public (advance-phase (id uint) (new-phase uint))
  (let ((election (unwrap! (map-get? elections id) (err ERR-ELECTION-NOT-FOUND))))
    (asserts! (not (get finalized election)) (err ERR-PHASE-LOCKED))
    (asserts! (or (is-eq tx-sender (get admin election)) (is-some (index-of (default-to (list) (map-get? election-admins id)) tx-sender))) (err ERR-UNAUTHORIZED))
    (try! (validate-phase-transition id new-phase))
    (map-set elections id (merge election { current-phase: new-phase }))
    (log-phase-transition id new-phase)
    (ok new-phase)
  )
)

(define-public (add-admin (id uint) (new-admin principal))
  (let ((election (unwrap! (map-get? elections id) (err ERR-ELECTION-NOT-FOUND)))
        (current-admins (default-to (list) (map-get? election-admins id))))
    (asserts! (is-eq tx-sender (get admin election)) (err ERR-INVALID-ADMIN))
    (asserts! (< (len current-admins) u10) (err ERR-UNAUTHORIZED))
    (asserts! (is-none (index-of current-admins new-admin)) (err ERR-UNAUTHORIZED))
    (map-set election-admins id (append current-admins new-admin))
    (ok true)
  )
)

(define-public (finalize-election (id uint))
  (let ((election (unwrap! (map-get? elections id) (err ERR-ELECTION-NOT-FOUND))))
    (asserts! (is-eq (get current-phase election) PHASE-CLOSED) (err ERR-INVALID-PHASE))
    (asserts! (or (is-eq tx-sender (get admin election)) (is-some (index-of (default-to (list) (map-get? election-admins id)) tx-sender))) (err ERR-UNAUTHORIZED))
    (map-set elections id (merge election { finalized: true }))
    (ok true)
  )
)

(define-read-only (get-phase-transition-log (id uint))
  (ok (default-to (list) (map-get? phase-transition-log id)))
)