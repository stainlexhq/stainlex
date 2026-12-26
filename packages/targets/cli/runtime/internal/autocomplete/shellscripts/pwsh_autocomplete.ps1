# Completes {{binary}} in PowerShell. Load it with: {{binary}} @completion pwsh | Out-String | Invoke-Expression

Register-ArgumentCompleter -Native -CommandName '{{binary}}', '{{binary}}.exe' -ScriptBlock {
    param($wordToComplete, $commandAst, $cursorPosition)

    $words = @($commandAst.CommandElements | Select-Object -Skip 1 |
        Where-Object { $_.Extent.EndOffset -lt $cursorPosition } |
        ForEach-Object {
            # The text as typed: nothing in it is evaluated.
            if ($_ -is [System.Management.Automation.Language.StringConstantExpressionAst]) { $_.Value } else { $_.Extent.Text }
        })
    $current = "$wordToComplete"
    if ($current -eq '' -and ($PSVersionTable.PSVersion -lt [version]'7.3' -or $PSNativeCommandArgumentPassing -eq 'Legacy')) {
        # Older versions leave an empty argument out.
        $current = '""'
    }

    $encoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        $answer = @(& '{{binary}}' __complete @words $current 2>$null)
    } finally {
        [Console]::OutputEncoding = $encoding
    }

    # With no result, PowerShell completes files itself.
    $answer | Select-Object -Skip 1 | ForEach-Object {
        $name, $description = $_ -split "`t", 2
        if (-not $description) { $description = $name }
        [System.Management.Automation.CompletionResult]::new($name, $name, 'ParameterValue', $description)
    }
}
