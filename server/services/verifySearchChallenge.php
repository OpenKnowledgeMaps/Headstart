<?php

/**
 * Rejects a search request and returns a JSON error.
 */
function rejectSearchChallenge(
    int $status = 403,
    string $message = 'Invalid or expired search challenge.'
): void {

    error_log(sprintf(
        '[POW] Rejected | endpoint=%s | status=%d | ip=%s',
        basename($_SERVER['SCRIPT_FILENAME'] ?? 'unknown'),
        $status,
        $_SERVER['REMOTE_ADDR'] ?? 'unknown'
    ));

    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }

    http_response_code($status);
    header('Content-Type: application/json');

    echo json_encode([
        'success' => false,
        'error' => $message
    ]);

    exit;
}


/**
 * Verifies a server-issued search challenge.
 *
 * A difficulty of zero indicates that Search Flow has
 * exempted the client from computational proof of work.
 */
function verifySearchChallenge(string $expected_service): void
{
    // Retrieve proof-of-work parameters
    $challenge = $_POST['pow_challenge'] ?? null;
    $nonce = $_POST['pow_nonce'] ?? null;

    // Validate the submitted parameters
    if (
        !is_string($challenge) ||
        !preg_match('/\A[a-f0-9]{64}\z/', $challenge) ||
        !is_string($nonce) ||
        !preg_match('/\A(?:0|[1-9][0-9]{0,9})\z/', $nonce)
    ) {
        rejectSearchChallenge();
    }

    // Open the existing PHP session
    if (session_status() !== PHP_SESSION_ACTIVE) {
        if (
            !isset($_COOKIE[session_name()]) ||
            !session_start()
        ) {
            rejectSearchChallenge();
        }
    }

    // Retrieve the originally issued challenge
    $entry = $_SESSION['search_pow'][$challenge] ?? null;

    // Check existence, expiration and service
    if (
        !is_array($entry) ||
        $entry['expires'] < time() ||
        $entry['service'] !== $expected_service
    ) {
        rejectSearchChallenge();
    }

    // Retrieve the server-defined difficulty
    $difficulty = $entry['difficulty'];

    if (
        !is_int($difficulty) ||
        $difficulty < 0 ||
        $difficulty > 256
    ) {
        rejectSearchChallenge();
    }

    if ($difficulty === 0) {

        // Verify that this is a valid IP exemption
        if (
            $nonce !== "0" ||
            !isset($entry['exempt_ip']) ||
            $entry['exempt_ip'] !== ($_SERVER['REMOTE_ADDR'] ?? null)
        ) {
            rejectSearchChallenge();
        }

    } else {

        // Calculate SHA-256 only once
        $hash = hash(
            'sha256',
            $challenge . ':' . $nonce,
            true
        );

        $full_bytes = intdiv($difficulty, 8);
        $remaining_bits = $difficulty % 8;

        // Verify complete zero bytes
        for ($i = 0; $i < $full_bytes; $i++) {
            if (ord($hash[$i]) !== 0) {
                rejectSearchChallenge();
            }
        }

        // Verify remaining zero bits
        if (
            $remaining_bits > 0 &&
            (ord($hash[$full_bytes]) >> (8 - $remaining_bits)) !== 0
        ) {
            rejectSearchChallenge();
        }
    }

    // Consume the challenge to prevent reuse
    unset($_SESSION['search_pow'][$challenge]);

    // Release the session lock before search processing
    if (!session_write_close()) {
        rejectSearchChallenge(
            500,
            'Could not save search challenge state.'
        );
    }

    // Remove proof-of-work parameters
    unset($_POST['pow_challenge'], $_POST['pow_nonce']);
}