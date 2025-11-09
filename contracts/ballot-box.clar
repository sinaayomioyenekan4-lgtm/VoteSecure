;; ballot-box.clar

(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-ELECTION-NOT-FOUND u101)
(define-constant ERR-INVALID-PHASE u102)
(define-constant ERR-VOTER-NOT-REGISTERED u103)
(define-constant ERR-ALREADY-VOTED u104)
(define-constant ERR-INVALID-CANDIDATE u105)
(define-constant ERR-COMMITMENT-LOCKED u106)
(define-constant ERR-REVEAL-FAILED u107)
(define-constant ERR-INVALID-COMMITMENT u108)

(define-constant PHASE-VOTING u1)
(define-constant PHASE-REVEAL u2)

(define-map public-votes
  { election-id: uint, voter: principal }
  { candidate: uint, weight: uint, block: uint }
)

(define-map commitments
  { election-id: uint, voter: principal }
  { commitment: (buff 32), block: uint }
)

(define-map revealed-votes
  { election-id: uint, voter: principal }
  { candidate: uint, weight: uint, salt: (buff 32) }
)

(define-read-only (has-voted (election-id uint) (voter principal))
  (or
    (is-some (map-get? public-votes { election-id: election-id, voter: voter }))
    (is-some (map-get? commitments { election-id: election-id, voter: voter }))
  )
)

(define-read-only (get-public-vote (election-id uint) (voter principal))
  (map-get? public-votes { election-id: election-id, voter: voter })
)

(define-read-only (get-commitment (election-id uint) (voter principal))
  (map-get? commitments { election-id: election-id, voter: voter })
)

(define-read-only (get-revealed-vote (election-id uint) (voter principal))
  (map-get? revealed-votes { election-id: election-id, voter: voter })
)

(define-public (cast-public-vote (election-id uint) (candidate uint))
  (let ((voter-data (contract-call? .voter-registry get-voter election-id tx-sender))
        (phase (unwrap! (contract-call? .election-core get-current-phase election-id) (err ERR-ELECTION-NOT-FOUND)))
        (election (unwrap! (contract-call? .election-core get-election election-id) (err ERR-ELECTION-NOT-FOUND))))
    (asserts! (is-eq phase PHASE-VOTING) (err ERR-INVALID-PHASE))
    (asserts! (is-some voter-data) (err ERR-VOTER-NOT-REGISTERED))
    (asserts! (not (has-voted election-id tx-sender)) (err ERR-ALREADY-VOTED))
    (let ((weight (get weight (unwrap! voter-data (err ERR-VOTER-NOT-REGISTERED)))))
      (asserts! (is-some (index-of (get candidates election) candidate)) (err ERR-INVALID-CANDIDATE))
      (map-set public-votes
        { election-id: election-id, voter: tx-sender }
        { candidate: candidate, weight: weight, block: block-height }
      )
      (ok true)
    )
  )
)

(define-public (commit-vote (election-id uint) (commitment (buff 32)))
  (let ((voter-data (contract-call? .voter-registry get-voter election-id tx-sender))
        (phase (unwrap! (contract-call? .election-core get-current-phase election-id) (err ERR-ELECTION-NOT-FOUND))))
    (asserts! (is-eq phase PHASE-VOTING) (err ERR-INVALID-PHASE))
    (asserts! (is-some voter-data) (err ERR-VOTER-NOT-REGISTERED))
    (asserts! (not (has-voted election-id tx-sender)) (err ERR-ALREADY-VOTED))
    (map-set commitments
      { election-id: election-id, voter: tx-sender }
      { commitment: commitment, block: block-height }
    )
    (ok true)
  )
)

(define-public (reveal-vote (election-id uint) (candidate uint) (salt (buff 32)))
  (let ((commitment-data (unwrap! (get-commitment election-id tx-sender) (err ERR-COMMITMENT-LOCKED)))
        (phase (unwrap! (contract-call? .election-core get-current-phase election-id) (err ERR-ELECTION-NOT-FOUND)))
        (voter-data (unwrap! (contract-call? .voter-registry get-voter election-id tx-sender) (err ERR-VOTER-NOT-REGISTERED)))
        (election (unwrap! (contract-call? .election-core get-election election-id) (err ERR-ELECTION-NOT-FOUND))))
    (asserts! (is-eq phase PHASE-REVEAL) (err ERR-INVALID-PHASE))
    (let ((expected-commitment (keccak256 (concat (to-consensus-buff? candidate) salt))))
      (asserts! (is-eq expected-commitment (get commitment commitment-data)) (err ERR-INVALID-COMMITMENT))
      (let ((weight (get weight voter-data)))
        (asserts! (is-some (index-of (get candidates election) candidate)) (err ERR-INVALID-CANDIDATE))
        (map-set revealed-votes
          { election-id: election-id, voter: tx-sender }
          { candidate: candidate, weight: weight, salt: salt }
        )
        (map-delete commitments { election-id: election-id, voter: tx-sender })
        (ok true)
      )
    )
  )
)

(define-public (admin-cast-vote (election-id uint) (voter principal) (candidate uint))
  (let ((is-admin (contract-call? .election-core is-admin election-id tx-sender)))
    (asserts! (unwrap! is-admin (err ERR-UNAUTHORIZED)) (err ERR-UNAUTHORIZED))
    (let ((voter-data (contract-call? .voter-registry get-voter election-id voter))
          (phase (unwrap! (contract-call? .election-core get-current-phase election-id) (err ERR-ELECTION-NOT-FOUND)))
          (election (unwrap! (contract-call? .election-core get-election election-id) (err ERR-ELECTION-NOT-FOUND))))
      (asserts! (is-eq phase PHASE-VOTING) (err ERR-INVALID-PHASE))
      (asserts! (is-some voter-data) (err ERR-VOTER-NOT-REGISTERED))
      (asserts! (not (has-voted election-id voter)) (err ERR-ALREADY-VOTED))
      (let ((weight (get weight (unwrap! voter-data (err ERR-VOTER-NOT-REGISTERED)))))
        (asserts! (is-some (index-of (get candidates election) candidate)) (err ERR-INVALID-CANDIDATE))
        (map-set public-votes
          { election-id: election-id, voter: voter }
          { candidate: candidate, weight: weight, block: block-height }
        )
        (ok true)
      )
    )
  )
)