// A stand-in for the Azure Artifacts Credential Provider (UX-P7.19). It records its argv in argv.json beside its .dll
// and answers only the call nUIget makes, `-U <url> -N -F Json`, with the credential the test wrote to credential.txt
// beside it (the user name on the first line, the password on the second). Any other call exits 1.
using System.Text.Json;

var directory = AppContext.BaseDirectory;
File.WriteAllText(Path.Combine(directory, "argv.json"), JsonSerializer.Serialize(args));

if (args.Length != 5 || args[0] != "-U" || args[2] != "-N" || args[3] != "-F" || args[4] != "Json")
{
    Console.Error.WriteLine("The stand-in answers only -U <url> -N -F Json.");
    return 1;
}

var lines = File.ReadAllLines(Path.Combine(directory, "credential.txt"));
Console.WriteLine(JsonSerializer.Serialize(new { Username = lines[0], Password = lines[1] }));
return 0;
