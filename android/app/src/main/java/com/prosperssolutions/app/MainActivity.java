package com.prosperssolutions.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Real folder access (pick a folder, then sort it in place). Must be added before the app starts.
        registerPlugin(PhoneFoldersPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
