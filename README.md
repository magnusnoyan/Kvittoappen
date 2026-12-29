# Kvitton

Webbapp för iPhone som fotar kvitton, läser av dem och samlar uppgifterna i Excel. Appen är statisk: ingen server, inget konto och inget byggsteg.

## Kom igång

1. Öppna appens adress i Safari på telefonen.
2. Tryck på dela-knappen och välj **Lägg till på hemskärmen**.
3. Öppna Kvitton från hemskärmen innan du läser in några foton. Annars sparas de i Safari och följer inte med.

Läs in gamla foton i omgångar om ungefär 100. Foton som redan finns hoppas över, så det gör inget om du väljer samma igen.

## Vad appen gör

- Läser av vad som köpts, datum, kostnad, moms och företag. Det som inte hittas lämnas tomt och markeras i gult.
- Räknar ihop varornas priser och flaggar kvittot om summan inte stämmer med totalen.
- Låter dig stänga av uppgifter du inte behöver. Valet sparas.
- Exporterar en Excel-fil med en rad per kvitto, och en zip-fil med fotona i en mapp per datum.
- Återställer kvitton från en tidigare zip-fil.

## Avläsning

**Gratis:** körs i telefonen med Tesseract. Kontrollera beloppen, särskilt på skrynkliga eller blekta kvitton.

**AI:** kräver en egen API-nyckel från [Claude Console](https://platform.claude.com). Fotona skickas då till Anthropic och användningen debiteras kontot. Nyckeln sparas oskyddad i telefonens webbläsare. Använd en egen nyckel för appen, med en utgiftsgräns.

## Var kvittona finns

Bara i telefonen. De laddas aldrig upp till GitHub. Exportera zip-filen regelbundet, eftersom den är den enda säkerhetskopian.

## Publicera

Settings → Pages → Deploy from a branch → `main` och `/ (root)`.

## Bibliotek

[Tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0), [ExcelJS](https://github.com/exceljs/exceljs) (MIT) och Familjen Grotesk (OFL).
