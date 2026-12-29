; MinBrowser NSIS Installer & Clean Uninstaller Customization (Per-User HKCU)
; Registers MinBrowser as a Windows Default Browser option (http/https/.html)
; and optionally removes both %APPDATA%\MinBrowser and %APPDATA%\MinBrowser-Profiles on full uninstall.

!macro customInstall
  ; Register ProgID for HTML / HTTP / HTTPS links
  WriteRegStr HKCU "Software\Classes\MinBrowserHTML" "" "MinBrowser HTML Document"
  WriteRegStr HKCU "Software\Classes\MinBrowserHTML\DefaultIcon" "" "$INSTDIR\MinBrowser.exe,0"
  WriteRegStr HKCU "Software\Classes\MinBrowserHTML\shell\open\command" "" '"$INSTDIR\MinBrowser.exe" "%1"'

  ; Register StartMenuInternet client capabilities so Windows Settings -> Default Apps lists MinBrowser
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser" "" "MinBrowser"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\DefaultIcon" "" "$INSTDIR\MinBrowser.exe,0"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\shell\open\command" "" '"$INSTDIR\MinBrowser.exe"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\Capabilities" "ApplicationName" "MinBrowser"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\Capabilities" "ApplicationDescription" "Ultra-light personal Chromium browser by MinStudio"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\Capabilities" "ApplicationIcon" "$INSTDIR\MinBrowser.exe,0"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\Capabilities\URLAssociations" "http" "MinBrowserHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\Capabilities\URLAssociations" "https" "MinBrowserHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\Capabilities\FileAssociations" ".htm" "MinBrowserHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\MinBrowser\Capabilities\FileAssociations" ".html" "MinBrowserHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "MinBrowser" "Software\Clients\StartMenuInternet\MinBrowser\Capabilities"
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "MinBrowser"
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\MinBrowser"
    DeleteRegKey HKCU "Software\Classes\MinBrowserHTML"

    IfSilent skipDataWipe
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
        "Remove all MinBrowser user data, bookmarks, password vault, and additional profiles (%APPDATA%\MinBrowser & MinBrowser-Profiles)?" \
        IDNO skipDataWipe
      RMDir /r "$APPDATA\MinBrowser"
      RMDir /r "$APPDATA\MinBrowser-Profiles"
      RMDir /r "$APPDATA\@minbrowser"
    skipDataWipe:
  ${endIf}
!macroend
