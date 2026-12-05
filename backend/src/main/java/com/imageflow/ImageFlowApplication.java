package com.imageflow;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.scheduling.annotation.EnableScheduling;

/** ImageFlow modular monolith (non-clinical portfolio software). */
@SpringBootApplication
@EnableScheduling
@ConfigurationPropertiesScan
public class ImageFlowApplication {
    public static void main(String[] args) {
        SpringApplication.run(ImageFlowApplication.class, args);
    }
}
