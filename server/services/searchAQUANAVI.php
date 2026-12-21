<?php
header('Content-type: application/json');

require_once __DIR__ . '/verifySearchChallenge.php';
verifySearchChallenge('aquanavi');

require_once dirname(__FILE__) . '/../classes/headstart/library/CommUtils.php';
require_once dirname(__FILE__) . '/search.php';

use headstart\library;

// Get real request parameters
$query = library\CommUtils::getParameter($_POST, "q");
$precomputed_id = $_POST["unique_id"] ?? null;

// Mock some request parameters
$post_params = $_POST;
$post_params["min_descsize"] = "0";
$post_params["lang_id"] = ["all-lang"];
$post_params["vis_type"] = "geomap";
$post_params["from"] = "1665-01-01";
$post_params["to"] = date("Y-m-d");
$post_params["document_types"] = ["F"];
$post_params["sorting"] = "most-relevant";
$post_params["time_range"] = "user-defined";

// And some others...
$params_array = ["from", "to", "document_types", "sorting", "min_descsize", "lang_id", "vis_type"];

// Optional keys must be listed here so packParamsJSON() includes them in vis_params (see searchBASE.php).
$optional_params = ["custom_title", "q_advanced"];
foreach ($optional_params as $param) {
  if (isset($post_params[$param])) {
    $params_array[] = $param;
  }
}

$result = search("aquanavi", $query, $post_params, $params_array, true, true, null, $precomputed_id, false);
echo $result
?>
