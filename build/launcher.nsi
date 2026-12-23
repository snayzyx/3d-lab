# 3D-Lab: a single exe with nothing to install. The first start unpacks the app into the user's own
# folder; the next ones open it straight away. A new version takes the place of the old one.
!include "common.nsh"
!include "extractAppPackage.nsh"

CRCCheck off
WindowIcon off
RequestExecutionLevel user
Icon "${MUI_ICON}"

!define HOME "$LOCALAPPDATA\${PRODUCT_NAME}"

Function .onInit
  !insertmacro check64BitAndSetRegView
  ${StdUtils.GetAllParameters} $R0 0

  # One folder for each build, named after what it holds
  StrCpy $R1 "${APP_64_HASH}" 12
  StrCpy $INSTDIR "${HOME}\app-$R1"

  ${ifNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    InitPluginsDir
    Banner::show "3D-Lab se prépare…"
    File /oname=$PLUGINSDIR\app.7z "${APP_64}"
    # Unpacked aside, then renamed: a start that is cut short never leaves half an app
    System::Call 'kernel32::GetCurrentProcessId() i .R2'
    SetOutPath "$INSTDIR.$R2"
    Nsis7z::Extract "$PLUGINSDIR\app.7z"
    SetOutPath "$EXEDIR"
    Rename "$INSTDIR.$R2" "$INSTDIR"
    Banner::destroy
    ${ifNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      RMDir /r "$INSTDIR.$R2"
      MessageBox MB_OK|MB_ICONEXCLAMATION "3D-Lab n'a pas pu se préparer dans ${HOME}. Vérifie qu'il reste 500 Mo sur le disque, puis relance."
      Quit
    ${endIf}
    StrCpy $R3 "new"
  ${endIf}

  SetOutPath "$EXEDIR"
  Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" $R0'

  # Older versions go, except one that is still open: its folder refuses to be renamed
  ${if} $R3 == "new"
    FindFirst $R4 $R5 "${HOME}\app-*"
    ${doWhile} $R5 != ""
      ${if} $R5 != "app-$R1"
        ClearErrors
        Rename "${HOME}\$R5" "${HOME}\$R5.old"
        ${ifNot} ${Errors}
          RMDir /r "${HOME}\$R5.old"
        ${endIf}
      ${endIf}
      FindNext $R4 $R5
    ${loop}
    FindClose $R4
  ${endIf}
  SetErrorLevel 0
  Quit
FunctionEnd

Section
SectionEnd
