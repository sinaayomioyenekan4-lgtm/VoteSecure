;; voter-registry.clar

(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-ALREADY-REGISTERED u101)
(define-constant ERR-NOT-REGISTERED u102)
(define-constant ERR-REGISTRATION-CLOSED u103)
(define-constant ERR-INVALID-ELECTION u104)
(define-constant ERR-ELIGIBILITY-FAILED u105)
(define-constant ERR-WEIGHT-ZERO u106)
(define-constant ERR-EXCEEDS-MAX-WEIGHT u107)

(define-constant MAX-VOTERS u10000)
(define-constant MAX-WEIGHT u1000000)

(define-map voter-registry
  { election-id: uint, voter: principal }
  { weight: uint, registered-at: uint, eligibility-proof: (optional (buff 32)) }
)

(define-map election-voter-count uint uint)
(define-map election-total-weight uint uint)

(define-read-only (is-registered (election-id uint) (voter principal))
  (is-some (map-get? voter-registry { election-id: election-id, voter: voter }))
)

(define-read-only (get-voter-info (election-id uint) (voter principal))
  (map-get? voter-registry { election-id: election-id, voter: voter })
)

(define-read-only (get-voter-count (election-id uint))
  (default-to u0 (map-get? election-voter-count election-id))
)

(define-read-only (get-total-weight (election-id uint))
  (default-to u0 (map-get? election-total-weight election-id))
)

(define-private (call-eligibility (election-id uint) (voter principal))
  (let ((election (unwrap! (contract-call? .election-core get-election election-id) (err ERR-INVALID-ELECTION))))
    (let ((eligibility-contract (get eligibility-contract election)))
      (contract-call? eligibility-contract check-eligibility voter election-id)
    )
  )
)

(define-public (register-voter (election-id uint) (weight uint) (eligibility-proof (optional (buff 32))))
  (let ((current-phase (unwrap! (contract-call? .election-core get-current-phase election-id) (err ERR-INVALID-ELECTION))))
    (asserts! (is-eq current-phase u0) (err ERR-REGISTRATION-CLOSED))
    (asserts! (is-none (map-get? voter-registry { election-id: election-id, voter: tx-sender })) (err ERR-ALREADY-REGISTERED))
    (asserts! (> weight u0) (err ERR-WEIGHT-ZERO))
    (asserts! (<= weight MAX-WEIGHT) (err ERR-EXCEEDS-MAX-WEIGHT))
    (let ((voter-count (get-voter-count election-id)))
      (asserts! (< voter-count MAX-VOTERS) (err ERR-UNAUTHORIZED))
      (let ((eligible (try! (call-eligibility election-id tx-sender))))
        (asserts! eligible (err ERR-ELIGIBILITY-FAILED))
        (map-set voter-registry
          { election-id: election-id, voter: tx-sender }
          { weight: weight, registered-at: block-height, eligibility-proof: eligibility-proof }
        )
        (map-set election-voter-count election-id (+ voter-count u1))
        (map-set election-total-weight election-id (+ (get-total-weight election-id) weight))
        (ok true)
      )
    )
  )
)

(define-public (update-voter-weight (election-id uint) (new-weight uint))
  (let ((voter-info (unwrap! (get-voter-info election-id tx-sender) (err ERR-NOT-REGISTERED))))
    (let ((current-phase (unwrap! (contract-call? .election-core get-current-phase election-id) (err ERR-INVALID-ELECTION))))
      (asserts! (is-eq current-phase u0) (err ERR-REGISTRATION-CLOSED))
      (asserts! (> new-weight u0) (err ERR-WEIGHT-ZERO))
      (asserts! (<= new-weight MAX-WEIGHT) (err ERR-EXCEEDS-MAX-WEIGHT))
      (let ((old-weight (get weight voter-info))
            (total-weight (get-total-weight election-id)))
        (map-set voter-registry
          { election-id: election-id, voter: tx-sender }
          (merge voter-info { weight: new-weight })
        )
        (map-set election-total-weight election-id (- (+ total-weight new-weight) old-weight))
        (ok true)
      )
    )
  )
)

(define-public (deregister-voter (election-id uint))
  (let ((voter-info (unwrap! (get-voter-info election-id tx-sender) (err ERR-NOT-REGISTERED))))
    (let ((current-phase (unwrap! (contract-call? .election-core get-current-phase election-id) (err ERR-INVALID-ELECTION))))
      (asserts! (is-eq current-phase u0) (err ERR-REGISTRATION-CLOSED))
      (let ((weight (get weight voter-info))
            (voter-count (get-voter-count election-id)))
        (map-delete voter-registry { election-id: election-id, voter: tx-sender })
        (map-set election-voter-count election-id (- voter-count u1))
        (map-set election-total-weight election-id (- (get-total-weight election-id) weight))
        (ok true)
      )
    )
  )
)