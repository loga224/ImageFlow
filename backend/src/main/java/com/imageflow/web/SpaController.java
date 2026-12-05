package com.imageflow.web;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** React client-side routes are served index.html (the shell holds no data; all data comes from authenticated APIs). */
@Controller
public class SpaController {
    @GetMapping({"/", "/login", "/dashboard", "/patients", "/patients/**", "/orders", "/orders/**", "/worklist", "/studies/**",
            "/reconciliation", "/reconciliation/**", "/reports/**", "/users", "/settings", "/audit", "/interop", "/viewer/**"})
    public String index() { return "forward:/index.html"; }
}
