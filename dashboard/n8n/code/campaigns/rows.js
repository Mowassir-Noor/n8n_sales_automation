// DB - Campaign action: one item per sheet row for the append / update node (auto-map).
return $('Plan Campaign').first().json.rows.map(json => ({ json }));
